import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  ChatNotConfiguredError,
  chatRagProvider,
  getChatBackend,
  type ChatBackend,
  type ChatMessage,
} from '@/features/chat/ragAdapter';
import { colors, radius, spacing, typography } from '@/ui/theme';

const SUGGESTIONS = [
  'Where did my money go this month?',
  'How am I doing on my budgets?',
  'Compare this month with last month',
] as const;

let messageSeq = 0;

function createChatMessage(
  role: ChatMessage['role'],
  text: string,
  isError = false,
): ChatMessage {
  messageSeq += 1;
  return {
    id: `${role}_${messageSeq}`,
    role,
    text,
    createdAt: Date.now(),
    ...(isError ? { isError: true } : {}),
  };
}

export default function ChatScreen() {
  const listRef = useRef<FlatList<ChatMessage>>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [backend, setBackend] = useState<ChatBackend | null | undefined>(
    undefined,
  );

  // Re-check the saved local LLM and Cloudflare configs every time the tab
  // gains focus, so returning from settings enables or disables the composer.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;

      getChatBackend()
        .then((active) => {
          if (!cancelled) setBackend(active);
        })
        .catch(() => {
          if (!cancelled) setBackend(null);
        });

      return () => {
        cancelled = true;
      };
    }, []),
  );

  const send = async (override?: string) => {
    const prompt = (override ?? input).trim();
    if (!prompt || sending) return;

    if (backend === undefined) return;
    if (backend === null) {
      router.push('/llm-settings');
      return;
    }

    const userMessage = createChatMessage('user', prompt);
    const nextHistory = [...messages, userMessage];
    setMessages(nextHistory);
    setInput('');
    setSending(true);

    try {
      const reply = await chatRagProvider.sendMessage(prompt, nextHistory);
      setMessages((prev) => [
        ...prev,
        createChatMessage('assistant', reply.text),
      ]);
    } catch (reason: unknown) {
      if (reason instanceof ChatNotConfiguredError) {
        setBackend(null);
      }
      setMessages((prev) => [
        ...prev,
        createChatMessage(
          'assistant',
          reason instanceof Error
            ? reason.message
            : 'Could not generate a response right now.',
          true,
        ),
      ]);
    } finally {
      setSending(false);
    }
  };

  const ready = backend !== undefined && backend !== null;
  const canSend = input.trim().length > 0 && !sending && ready;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <View style={styles.header}>
          <Text style={styles.title}>Chat</Text>
          <View style={styles.headerActions}>
            {messages.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear chat"
                onPress={() => setMessages([])}
                style={({ pressed }) => [
                  styles.clearButton,
                  pressed && styles.clearButtonPressed,
                ]}>
                <Text style={styles.clearButtonText}>Clear</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="AI assistant settings"
              onPress={() => router.push('/chat-settings')}
              style={({ pressed }) => [
                styles.settingsButton,
                pressed && styles.clearButtonPressed,
              ]}>
              <Ionicons
                name="settings-outline"
                size={18}
                color={colors.textMuted}
              />
            </Pressable>
          </View>
        </View>

        {backend === undefined ? (
          <View style={styles.centered}>
            <ActivityIndicator color={colors.primary} />
          </View>
        ) : backend === null ? (
          <View style={styles.centered}>
            <View style={styles.setupCard}>
              <View style={styles.setupIcon}>
                <Ionicons
                  name="sparkles-outline"
                  size={26}
                  color={colors.primary}
                />
              </View>
              <Text style={styles.setupTitle}>Connect your AI assistant</Text>
              <Text style={styles.setupBody}>
                Connect a local model such as Ollama, or use Cloudflare Workers
                AI, to ask questions about your spending. Everything is stored
                on this device.
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open Local LLM settings"
                onPress={() => router.push('/llm-settings')}
                style={({ pressed }) => [
                  styles.setupButton,
                  pressed && styles.sendButtonPressed,
                ]}>
                <Text style={styles.setupButtonText}>Local LLM settings</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open Cloudflare AI settings"
                onPress={() => router.push('/chat-settings')}
                style={({ pressed }) => [
                  styles.setupLinkButton,
                  pressed && styles.setupLinkPressed,
                ]}>
                <Text style={styles.setupLinkText}>Cloudflare settings</Text>
              </Pressable>
              <Text style={styles.setupPrivacy}>
                Only a spending summary and your messages are sent to the
                provider you choose.
              </Text>
            </View>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            style={styles.flex}
            data={messages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={[
              styles.messageList,
              messages.length === 0 && styles.emptyList,
            ]}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => {
              if (messages.length > 0) {
                listRef.current?.scrollToEnd({ animated: true });
              }
            }}
            renderItem={({ item }) => {
              const isUser = item.role === 'user';
              return (
                <View
                  style={[
                    styles.bubble,
                    isUser ? styles.bubbleUser : styles.bubbleBot,
                    item.isError && styles.bubbleError,
                  ]}>
                  <Text
                    style={[
                      styles.bubbleText,
                      isUser ? styles.bubbleTextUser : styles.bubbleTextBot,
                      item.isError && styles.bubbleTextError,
                    ]}>
                    {item.text}
                  </Text>
                </View>
              );
            }}
            ListEmptyComponent={
              <View style={styles.emptyState}>
                <Ionicons
                  name="chatbubble-ellipses-outline"
                  size={32}
                  color={colors.border}
                />
                <Text style={styles.emptyTitle}>Ask about your spending</Text>
                <Text style={styles.emptyText}>
                  Answers use your accounts, budgets, goals, and recent activity
                  from this device.
                </Text>
                <View style={styles.suggestionList}>
                  {SUGGESTIONS.map((suggestion) => (
                    <Pressable
                      key={suggestion}
                      accessibilityRole="button"
                      accessibilityLabel={suggestion}
                      disabled={sending}
                      onPress={() => {
                        void send(suggestion);
                      }}
                      style={({ pressed }) => [
                        styles.suggestionChip,
                        pressed && styles.suggestionChipPressed,
                      ]}>
                      <Text style={styles.suggestionText}>{suggestion}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            }
            ListFooterComponent={
              sending ? (
                <View style={styles.typingRow}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={styles.typingText}>Thinking…</Text>
                </View>
              ) : undefined
            }
          />
        )}

        <View style={styles.composerBar}>
          <TextInput
            value={input}
            onChangeText={setInput}
            editable={ready}
            placeholder={
              backend === null
                ? 'Set up AI to start chatting…'
                : 'Ask about your spending…'
            }
            placeholderTextColor={colors.textMuted}
            multiline
            maxLength={1000}
            style={[styles.input, !ready && styles.inputDisabled]}
            accessibilityLabel="Chat message"
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            disabled={!canSend}
            onPress={() => {
              void send();
            }}
            style={({ pressed }) => [
              styles.sendButton,
              !canSend && styles.sendButtonDisabled,
              pressed && canSend && styles.sendButtonPressed,
            ]}>
            <Ionicons name="arrow-up" size={18} color={colors.white} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  flex: {
    flex: 1,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  title: {
    fontSize: typography.title,
    fontWeight: '800',
    color: colors.text,
    letterSpacing: -0.5,
  },
  clearButton: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
  },
  clearButtonPressed: {
    opacity: 0.7,
  },
  settingsButton: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceMuted,
  },
  clearButtonText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.textMuted,
  },
  setupCard: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.xl,
    gap: spacing.sm,
  },
  setupIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.pill,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  setupTitle: {
    fontSize: typography.heading,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  setupBody: {
    fontSize: typography.body,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 22,
  },
  setupButton: {
    marginTop: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    alignItems: 'center',
  },
  setupButtonText: {
    color: colors.white,
    fontSize: typography.body,
    fontWeight: '700',
  },
  setupLinkButton: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  setupLinkPressed: {
    backgroundColor: colors.primarySoft,
  },
  setupLinkText: {
    color: colors.primary,
    fontSize: typography.caption,
    fontWeight: '700',
  },
  setupPrivacy: {
    marginTop: spacing.xs,
    fontSize: typography.caption,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
  },
  messageList: {
    padding: spacing.lg,
    gap: spacing.sm,
  },
  emptyList: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  emptyTitle: {
    marginTop: spacing.xs,
    fontSize: typography.body,
    fontWeight: '700',
    color: colors.text,
  },
  emptyText: {
    fontSize: typography.caption,
    color: colors.textMuted,
    textAlign: 'center',
    lineHeight: 18,
    maxWidth: 320,
  },
  suggestionList: {
    marginTop: spacing.md,
    gap: spacing.xs,
    alignItems: 'center',
  },
  suggestionChip: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  suggestionChipPressed: {
    backgroundColor: colors.primarySoft,
  },
  suggestionText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: colors.primary,
  },
  bubble: {
    maxWidth: '82%',
    borderRadius: radius.lg,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
  },
  bubbleUser: {
    alignSelf: 'flex-end',
    backgroundColor: colors.primary,
    borderBottomRightRadius: 4,
  },
  bubbleBot: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    borderBottomLeftRadius: 4,
  },
  bubbleError: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  bubbleText: {
    fontSize: typography.body,
    lineHeight: 21,
  },
  bubbleTextUser: {
    color: colors.white,
  },
  bubbleTextBot: {
    color: colors.text,
  },
  bubbleTextError: {
    color: colors.danger,
  },
  typingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingTop: spacing.xs,
  },
  typingText: {
    fontSize: typography.caption,
    color: colors.textMuted,
  },
  composerBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 110,
    backgroundColor: colors.background,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.body,
    color: colors.text,
  },
  inputDisabled: {
    opacity: 0.6,
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: {
    opacity: 0.4,
  },
  sendButtonPressed: {
    opacity: 0.8,
  },
});
