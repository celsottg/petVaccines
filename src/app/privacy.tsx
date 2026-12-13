import { Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrowserLink } from '@/components/BrowserLink';
import { Button } from '@/components/Button';
import { t } from '@/i18n';
import { useTheme } from '@/theme';

import english from '../../docs/privacy-policy.en.md';
import portuguese from '../../docs/privacy-policy.md';

const POLICY_URL = 'https://celsottg.github.io/petVaccines/privacidade/';

// The site and the app share the same two Markdown documents. Only the
// explicit browser action opens an external URL. The email stays selectable.
function policyLines(source: string) {
  return source.split(/\r?\n/)
    .filter((line) => line.trim() && !line.includes('](privacy-policy.'))
    .map((line) => ({
      heading: line.startsWith('#'),
      text: line.replace(/^#+ /, '').replace(/^- /, '• ').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`/g, ''),
    }));
}

const documents = { en: policyLines(english), pt: policyLines(portuguese) };

export default function PrivacyScreen() {
  const { colors, spacing, typography } = useTheme();
  const [language, setLanguage] = useState<'pt' | 'en'>('pt');
  const isEnglish = language === 'en';

  return (
    <SafeAreaView edges={['bottom']} style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ title: t('settings.about.privacyLink') }} />
      <ScrollView key={language} contentContainerStyle={{ padding: spacing.lg, gap: spacing.md }}>
        <Button
          variant="secondary"
          label={isEnglish ? t('privacy.portuguese') : t('privacy.english')}
          onPress={() => setLanguage(isEnglish ? 'pt' : 'en')}
        />
        {documents[language].map(({ heading, text }, index) => (
          <Text
            key={text}
            selectable
            accessibilityRole={heading ? 'header' : undefined}
            style={[
              heading ? (index === 0 ? typography.title : typography.subtitle) : typography.body,
              { color: colors.text },
            ]}>
            {text.split('**').map((part, i) => i % 2 ? <Text key={i} style={{ fontWeight: '700' }}>{part}</Text> : part)}
          </Text>
        ))}
        <BrowserLink
          label={isEnglish ? t('privacy.onlineEnglish') : t('privacy.online')}
          url={isEnglish ? POLICY_URL + 'en.html' : POLICY_URL}
          errorMessage={isEnglish ? t('privacy.errorEnglish') : undefined}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
