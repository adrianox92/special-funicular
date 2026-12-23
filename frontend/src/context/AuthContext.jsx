import React, { createContext, useContext, useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { invalidateApiAccessTokenCache } from '../lib/axios';
import { setOfferClickToken } from '../lib/offerClick';
import { isSafeReturnUrl } from '../utils/authReturnUrl';

const AuthContext = createContext(null);

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe ser usado dentro de un AuthProvider');
  }
  return context;
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Verificar sesión actual
    supabase.auth.getSession().then(({ data: { session } }) => {
      setOfferClickToken(session?.access_token);
      setUser(session?.user ?? null);
      setLoading(false);
    });

    // Escuchar cambios en la autenticación
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setOfferClickToken(session?.access_token);
      setUser(session?.user ?? null);
      setLoading(false);
    });

    return () => subscription.unsubscribe();
  }, []);

  const login = async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  };

  const loginWithOAuth = async (provider, returnPath) => {
    const safePath = isSafeReturnUrl(returnPath) ? returnPath.trim() : '/dashboard';
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}${safePath}`,
      },
    });
    if (error) throw error;
  };

  const loginWithGoogle = (returnPath) => loginWithOAuth('google', returnPath);

  const loginWithApple = (returnPath) => loginWithOAuth('apple', returnPath);

  const logout = async () => {
    invalidateApiAccessTokenCache();
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  };

  /** Envía un correo con enlace para establecer una contraseña nueva (Supabase Auth). */
  const requestPasswordReset = async (email) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) throw error;
  };

  const refreshUser = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    setUser(session?.user ?? null);
  };

  const value = {
    user,
    loading,
    login,
    loginWithGoogle,
    loginWithApple,
    logout,
    requestPasswordReset,
    refreshUser,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}; 