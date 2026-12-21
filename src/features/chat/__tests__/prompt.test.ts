import { buildChatMessages, CHAT_SYSTEM_PROMPT } from '../prompt';

describe('buildChatMessages', () => {
  it('puts the grounding context in the system prompt and the question last', () => {
    const messages = buildChatMessages({
      prompt: '  Where did my money go?  ',
      history: [],
      historyLimit: 5,
      context: 'SNAPSHOT DATA',
    });

    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain(CHAT_SYSTEM_PROMPT);
    expect(messages[0].content).toContain('SNAPSHOT DATA');
    expect(messages[1]).toEqual({
      role: 'user',
      content: 'Where did my money go?',
    });
  });

  it('drops the trailing copy of the current prompt before appending it', () => {
    const messages = buildChatMessages({
      prompt: 'And last month?',
      history: [
        { role: 'user', text: 'Hi' },
        { role: 'assistant', text: 'Hello' },
        { role: 'user', text: 'And last month?' },
      ],
      historyLimit: 10,
      context: 'ctx',
    });

    expect(messages.map((message) => message.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user',
    ]);
    expect(messages[3].content).toBe('And last month?');
    expect(
      messages.filter((message) => message.content === 'And last month?'),
    ).toHaveLength(1);
  });

  it('trims history to the configured limit and supports disabling it', () => {
    const history = [
      { role: 'user' as const, text: 'u1' },
      { role: 'assistant' as const, text: 'a1' },
      { role: 'user' as const, text: 'u2' },
      { role: 'assistant' as const, text: 'a2' },
    ];

    const limited = buildChatMessages({
      prompt: 'new',
      history,
      historyLimit: 2,
      context: 'ctx',
    });
    expect(limited.slice(1).map((message) => message.content)).toEqual([
      'u2',
      'a2',
      'new',
    ]);

    const disabled = buildChatMessages({
      prompt: 'new',
      history,
      historyLimit: 0,
      context: 'ctx',
    });
    expect(disabled.map((message) => message.content)).toEqual([
      disabled[0].content,
      'new',
    ]);
  });
});
