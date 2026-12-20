import React from 'react';
import { useTranslation } from 'react-i18next';
import DistributionBarChart from './DistributionBarChart';

const BrandDistributionChart = ({ data }) => {
  const { t } = useTranslation('dashboard');
  return (
    <DistributionBarChart
      data={data}
      title={t('charts.brand.title')}
      emptyText={t('charts.brand.empty')}
      color="var(--chart-1)"
    />
  );
};

export default BrandDistributionChart;
