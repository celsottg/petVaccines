import { useState } from 'react';
import { Linking, Pressable, Text } from 'react-native';

import { t } from '@/i18n';
import { useTheme } from '@/theme';

import { FormError } from './FormError';

interface Props {
  label: string;
  url: string;
  errorMessage?: string;
}

export function BrowserLink({ label, url, errorMessage = t('settings.about.browserError') }: Props) {
  const { colors, typography } = useTheme();
  const [failed, setFailed] = useState(false);

  async function open() {
    setFailed(false);
    try {
      await Linking.openURL(url);
    } catch {
      setFailed(true);
    }
  }

  return (
    <>
      <Pressable accessibilityRole="link" accessibilityLabel={label} onPress={open} style={{ minHeight: 48, justifyContent: 'center' }}>
        <Text style={[typography.label, { color: colors.primary }]}>{label}</Text>
      </Pressable>
      {failed ? <FormError message={errorMessage} /> : null}
    </>
  );
}
