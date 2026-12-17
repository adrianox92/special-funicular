import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Barcode } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { parseGtin } from '../utils/barcodeGtin';
import { barcodeCameraUiAvailable } from '../utils/barcodeSurface';

function stopStream(stream) {
  if (!stream) return;
  stream.getTracks().forEach((track) => track.stop());
}

async function startNativeDetector(video, onCode) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' } },
  });
  video.srcObject = stream;
  await video.play();
  const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    try {
      const codes = await detector.detect(video);
      const raw = codes && codes[0] && codes[0].rawValue;
      if (raw && parseGtin(raw)) {
        stopped = true;
        stopStream(stream);
        onCode(raw);
        return;
      }
    } catch {
      /* el frame aún no está listo */
    }
    if (!stopped) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return () => {
    stopped = true;
    stopStream(stream);
  };
}

async function startZxing(video, onCode) {
  const mod = await import('@zxing/browser');
  const reader = new mod.BrowserMultiFormatReader(new Map());
  reader.possibleFormats = [
    mod.BarcodeFormat.EAN_13,
    mod.BarcodeFormat.EAN_8,
    mod.BarcodeFormat.UPC_A,
  ];
  let stopped = false;
  const controls = await reader.decodeFromConstraints(
    { video: { facingMode: { ideal: 'environment' } } },
    video,
    (result) => {
      if (stopped || !result) return;
      const text = typeof result.getText === 'function' ? result.getText() : '';
      if (text && parseGtin(text)) {
        stopped = true;
        controls.stop();
        onCode(text);
      }
    },
  );
  return () => {
    stopped = true;
    controls.stop();
  };
}

async function startScanner(video, onCode) {
  if (!video) throw new Error('no video');
  if (typeof window.BarcodeDetector === 'function') {
    return startNativeDetector(video, onCode);
  }
  return startZxing(video, onCode);
}

export default function BarcodeScanButton({ onDetect }) {
  const { t } = useTranslation('vehicles');
  const [available, setAvailable] = useState(false);
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState('');
  const [manualError, setManualError] = useState(false);
  const [cameraDenied, setCameraDenied] = useState(false);
  const videoRef = useRef(null);
  const onDetectRef = useRef(onDetect);
  onDetectRef.current = onDetect;

  useEffect(() => {
    const update = () => setAvailable(barcodeCameraUiAvailable());
    update();
    if (typeof window.matchMedia !== 'function') return undefined;
    const coarse = window.matchMedia('(pointer: coarse)');
    const narrow = window.matchMedia('(max-width: 767px)');
    coarse.addEventListener?.('change', update);
    narrow.addEventListener?.('change', update);
    return () => {
      coarse.removeEventListener?.('change', update);
      narrow.removeEventListener?.('change', update);
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    let stop = () => {};
    let cancelled = false;
    setCameraDenied(false);
    (async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      if (cancelled) return;
      try {
        stop = await startScanner(videoRef.current, (code) => {
          if (cancelled) return;
          onDetectRef.current(code, 'camera');
          setOpen(false);
        });
      } catch {
        if (!cancelled) setCameraDenied(true);
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [open]);

  if (!available) return null;

  const submitManual = (event) => {
    event.preventDefault();
    if (!parseGtin(manual)) {
      setManualError(true);
      return;
    }
    onDetectRef.current(manual.trim(), 'manual');
    setManual('');
    setManualError(false);
    setOpen(false);
  };

  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        <Barcode className="size-4 mr-2" />
        {t('addPage.scanButton')}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('addPage.scanTitle')}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{t('addPage.scanHint')}</p>
          <video
            ref={videoRef}
            className="aspect-video w-full rounded-md bg-black"
            playsInline
            muted
            autoPlay
          />
          {cameraDenied ? (
            <p className="text-sm text-muted-foreground">{t('addPage.scanCameraDenied')}</p>
          ) : null}
          <form onSubmit={submitManual} className="space-y-2">
            <Label htmlFor="barcode-manual">{t('addPage.scanManualLabel')}</Label>
            <Input
              id="barcode-manual"
              inputMode="numeric"
              autoComplete="off"
              value={manual}
              onChange={(e) => {
                setManual(e.target.value);
                if (manualError) setManualError(false);
              }}
            />
            {manualError ? <p className="text-sm text-destructive">{t('addPage.scanInvalid')}</p> : null}
            <Button type="submit">{t('addPage.scanManualAction')}</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
