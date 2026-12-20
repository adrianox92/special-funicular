import React from 'react';
import { useTranslation } from 'react-i18next';
import DistributionBarChart from './DistributionBarChart';

const StoreDistributionChart = ({ data }) => {
  const { t } = useTranslation('dashboard');
  return (
    <DistributionBarChart
      data={data}
      title={t('charts.store.title')}
      emptyText={t('charts.store.empty')}
      color="var(--chart-2)"
    />
  );
};

export default StoreDistributionChart;
