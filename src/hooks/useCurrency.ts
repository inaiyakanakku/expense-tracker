import { useEffect, useState } from 'react';
import { CurrencyConfig, getCurrencyConfig } from '../constants/currencies';
import { getActiveCurrencyCode, subscribeActiveCurrency } from '../utils/money';

export function useCurrency(): CurrencyConfig {
  const [code, setCode] = useState(() => getActiveCurrencyCode());

  useEffect(() => {
    return subscribeActiveCurrency((next) => {
      setCode(next);
    });
  }, []);

  return getCurrencyConfig(code);
}
