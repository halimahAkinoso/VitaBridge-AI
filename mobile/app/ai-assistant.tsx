import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { agentChat, getNuraContext, sendNuraFeedback } from '../src/api';
import { useChildren } from '../src/features/children';
import { useAuth } from '../src/auth/AuthContext';
import { homeFor } from '../src/auth/routes';
import { errorMessage } from '../src/lib/errors';
import {
  AppText,
  Banner,
  CONTENT_MAX_WIDTH,
  ScreenHeader,
  palette,
  radius,
  spacing,
  TOUCH_TARGET,
  useTextScale,
} from '../src/ui';

type Source = 'saved_records' | 'education_library' | 'language_model' | 'safety_escalation' | 'intro';

type Message = {
  id: string;
  role: 'nura' | 'you';
  text: string;
  source?: Source;
  replyId?: string;
  urgent?: boolean;
  failed?: boolean;
  feedback?: 'helpful' | 'not_helpful';
};

const SOURCE_LABEL: Record<Source, string> = {
  saved_records: 'Based on your saved records',
  education_library: 'General health information',
  language_model: 'AI-generated general information. May contain mistakes',
  safety_escalation: 'Safety message',
  intro: '',
};

const SUGGESTIONS = {
  adult: [
    'What is my next step?',
    'How does sleep affect brain health?',
    'Why does hearing matter for the brain?',
    'What questions should I ask my doctor?',
  ],
  child: [
    'What is our next step?',
    'How can I support my child’s speech?',
    'How much screen time is OK for toddlers?',
    'What happens after I submit an observation?',
  ],
};

/** Renders **bold** segments (the "one next best action") as bold text. */
function RichText({ text, inverse, rtl }: { text: string; inverse?: boolean; rtl?: boolean }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <AppText
      tone={inverse ? 'inverse' : 'default'}
      style={rtl ? { writingDirection: 'rtl', textAlign: 'right' } : undefined}
    >
      {parts.map((part, index) =>
        part.startsWith('**') && part.endsWith('**') ? (
          <AppText key={index} variant="bodyStrong" tone={inverse ? 'inverse' : 'default'}>
            {part.slice(2, -2)}
          </AppText>
        ) : (
          part
        )
      )}
    </AppText>
  );
}

function TypingIndicator() {
  return (
    <View
      style={[styles.bubble, styles.nuraBubble, styles.typing]}
      accessibilityLiveRegion="polite"
      accessibilityLabel="Nura is writing a reply"
    >
      <ActivityIndicator size="small" color={palette.primary} />
      <AppText variant="caption" tone="muted">
        Nura is writing…
      </AppText>
    </View>
  );
}

export default function NuraAssistantScreen() {
  const { user, profileComplete } = useAuth();
  const scale = useTextScale();
  const [isArabic, setIsArabic] = useState(false);
  const [isChild, setIsChild] = useState(user?.role === 'parent');
  const [contextError, setContextError] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  // Guardians: Nura talks about the child chosen on the dashboard.
  const { selected: selectedChild } = useChildren();
  const personId = user?.role === 'parent' ? selectedChild?.id ?? null : null;

  useEffect(() => {
    if (user?.role === 'parent' && !personId) return;
    getNuraContext(personId)
      .then(({ data }) => {
        const arabic = data.language === 'ar';
        const child = data.person_type === 'child';
        setIsArabic(arabic);
        setIsChild(child);
        setMessages([
          {
            id: 'welcome',
            role: 'nura',
            source: 'intro',
            text: arabic
              ? 'مرحباً، أنا نورة، مساعدة VitaBridge للتثقيف الصحي. أستطيع شرح سجلاتك المحفوظة وتقديم معلومات عامة عن صحة الدماغ والنمو. لا أقدم تشخيصاً ولا أتخذ قرارات طبية.'
              : child
                ? `Hello, I'm Nura, VitaBridge's health-education assistant. I can explain ${selectedChild?.name ? `${selectedChild.name}'s` : "your child's"} saved records and next steps, and answer general questions about development. I don't diagnose or make clinical decisions.`
                : "Hello, I'm Nura, VitaBridge's health-education assistant. I can explain your saved records and next steps, and answer general questions about brain health. I don't diagnose or make clinical decisions.",
          },
        ]);
      })
      .catch((error) => setContextError(errorMessage(error)));
    // Re-introduce Nura when the guardian switches child.
  }, [personId]);

  const scrollToEnd = () =>
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);

  const send = async (raw = input, retryOf?: string) => {
    const text = raw.trim();
    if (!text || sending) return;
    setInput('');
    setMessages((items) => {
      let kept = items;
      if (retryOf) {
        // Drop the failed reply and the unanswered copy of the question.
        const at = items.findIndex((item) => item.id === retryOf);
        kept = items.filter(
          (item, index) =>
            item.id !== retryOf && !(index === at - 1 && item.role === 'you')
        );
      }
      return [...kept, { id: `you-${Date.now()}`, role: 'you', text }];
    });
    setSending(true);
    scrollToEnd();
    try {
      const { data } = await agentChat(text, personId);
      setMessages((items) => [
        ...items,
        {
          id: `nura-${data.reply_id ?? Date.now()}`,
          role: 'nura',
          text: data.reply,
          source: data.source,
          replyId: data.reply_id,
          urgent: data.urgent_human_support,
        },
      ]);
    } catch (error) {
      setMessages((items) => [
        ...items,
        {
          id: `error-${Date.now()}`,
          role: 'nura',
          text: `${errorMessage(error)}`,
          failed: true,
        },
      ]);
      // Keep the question so it can be resent.
      setInput(text);
    } finally {
      setSending(false);
      scrollToEnd();
    }
  };

  const rate = async (message: Message, rating: 'helpful' | 'not_helpful') => {
    if (!message.replyId) return;
    setMessages((items) =>
      items.map((item) => (item.id === message.id ? { ...item, feedback: rating } : item))
    );
    try {
      await sendNuraFeedback({ reply_id: message.replyId, rating });
    } catch {
      setMessages((items) =>
        items.map((item) => (item.id === message.id ? { ...item, feedback: undefined } : item))
      );
    }
  };

  const suggestions = isChild ? SUGGESTIONS.child : SUGGESTIONS.adult;
  const onlyWelcome = messages.length <= 1;

  return (
    <SafeAreaView style={styles.safe}>
      <ScreenHeader
        title="Nura AI"
        subtitle="Health education assistant · not a doctor"
        fallbackHref={homeFor(user?.role, profileComplete ?? true)}
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.column}>
            <Banner tone="info">
              Nura can be wrong and does not replace a healthcare professional.
              In an emergency, call your local emergency number. This
              conversation is not saved after you leave this screen.
            </Banner>

            {contextError ? (
              <Banner tone="warning" title="Nura is not available yet">
                {contextError}
              </Banner>
            ) : null}

            {messages.map((message) => (
              <View
                key={message.id}
                style={message.role === 'you' ? styles.rowYou : styles.rowNura}
              >
                {message.role === 'nura' && message.urgent ? (
                  <Banner tone="danger" title="Please get help now">
                    {message.text}
                  </Banner>
                ) : (
                  <View
                    style={[
                      styles.bubble,
                      message.role === 'you' ? styles.youBubble : styles.nuraBubble,
                      message.failed && styles.failedBubble,
                    ]}
                    accessible
                    accessibilityLabel={`${message.role === 'you' ? 'You' : 'Nura'}: ${message.text}`}
                  >
                    <RichText text={message.text} inverse={message.role === 'you'} rtl={isArabic} />
                  </View>
                )}

                {message.role === 'nura' && message.source && SOURCE_LABEL[message.source] ? (
                  <AppText variant="caption" tone="muted" style={styles.meta}>
                    {SOURCE_LABEL[message.source]}
                  </AppText>
                ) : null}

                {message.failed ? (
                  <Pressable
                    onPress={() => send(input, message.id)}
                    accessibilityRole="button"
                    style={styles.retry}
                  >
                    <MaterialCommunityIcons name="refresh" size={18} color={palette.primary} />
                    <AppText variant="label" tone="primary">
                      Try again
                    </AppText>
                  </Pressable>
                ) : null}

                {message.replyId && !message.urgent ? (
                  <View style={styles.feedback}>
                    <AppText variant="caption" tone="muted">
                      {message.feedback ? 'Thanks for your feedback' : 'Was this helpful?'}
                    </AppText>
                    {(['helpful', 'not_helpful'] as const).map((rating) => (
                      <Pressable
                        key={rating}
                        onPress={() => rate(message, rating)}
                        disabled={Boolean(message.feedback)}
                        accessibilityRole="button"
                        accessibilityLabel={rating === 'helpful' ? 'Helpful' : 'Not helpful'}
                        accessibilityState={{ selected: message.feedback === rating }}
                        style={[
                          styles.feedbackButton,
                          message.feedback === rating && styles.feedbackOn,
                        ]}
                      >
                        <MaterialCommunityIcons
                          name={rating === 'helpful' ? 'thumb-up-outline' : 'thumb-down-outline'}
                          size={18}
                          color={message.feedback === rating ? palette.textOnPrimary : palette.primary}
                        />
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            ))}

            {sending ? <TypingIndicator /> : null}

            {onlyWelcome && !contextError ? (
              <View style={styles.suggestions}>
                <AppText variant="label" tone="muted">
                  Try asking
                </AppText>
                {suggestions.map((suggestion) => (
                  <Pressable
                    key={suggestion}
                    onPress={() => send(suggestion)}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}
                  >
                    <MaterialCommunityIcons name="message-question-outline" size={18} color={palette.primary} />
                    <AppText variant="label" tone="primary" style={styles.flex}>
                      {suggestion}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        </ScrollView>

        <View style={styles.composer}>
          <View style={styles.composerRow}>
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder={isArabic ? 'اكتب سؤالك…' : 'Ask Nura a question…'}
              placeholderTextColor={palette.textMuted}
              accessibilityLabel="Message to Nura"
              multiline
              maxLength={1000}
              editable={!contextError}
              style={[
                styles.input,
                { fontSize: 17 * scale },
                isArabic && { textAlign: 'right', writingDirection: 'rtl' },
              ]}
            />
            <Pressable
              onPress={() => send()}
              disabled={!input.trim() || sending || Boolean(contextError)}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              accessibilityState={{ disabled: !input.trim() || sending }}
              style={[
                styles.send,
                (!input.trim() || sending) && styles.sendDisabled,
              ]}
            >
              <MaterialCommunityIcons name="send" size={22} color={palette.textOnPrimary} />
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.background },
  flex: { flex: 1 },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xl },
  column: { width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center', gap: spacing.md },
  rowYou: { alignItems: 'flex-end', gap: 4 },
  rowNura: { alignItems: 'flex-start', gap: 4 },
  bubble: {
    maxWidth: '88%',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
  },
  youBubble: { backgroundColor: palette.primary, borderBottomRightRadius: radius.sm },
  nuraBubble: {
    backgroundColor: palette.surface,
    borderWidth: 1,
    borderColor: palette.border,
    borderBottomLeftRadius: radius.sm,
  },
  failedBubble: { borderColor: palette.danger, backgroundColor: palette.dangerSoft },
  typing: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start' },
  meta: { paddingHorizontal: spacing.xs },
  retry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingHorizontal: spacing.xs,
  },
  feedback: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  feedbackButton: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.surface,
  },
  feedbackOn: { backgroundColor: palette.primary, borderColor: palette.primary },
  suggestions: { gap: spacing.xs },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: TOUCH_TARGET,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: palette.mint,
    backgroundColor: palette.primarySoft,
  },
  chipPressed: { backgroundColor: palette.mint },
  composer: {
    borderTopWidth: 1,
    borderTopColor: palette.border,
    backgroundColor: palette.surface,
    padding: spacing.sm,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.xs,
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    alignSelf: 'center',
  },
  input: {
    flex: 1,
    minHeight: TOUCH_TARGET,
    maxHeight: 140,
    borderWidth: 1.5,
    borderColor: palette.borderStrong,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: palette.text,
    backgroundColor: palette.surface,
  },
  send: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    borderRadius: radius.pill,
    backgroundColor: palette.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: { opacity: 0.45 },
});
