export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
}

export interface ChatResponse {
  text: string;
}

/**
 * Plug-in interface for an AI RAG backend. Replace `chatRagProvider` with
 * your RAG / LLM client when ready.
 */
export interface ChatRagProvider {
  sendMessage(
    prompt: string,
    history: readonly ChatMessage[],
  ): Promise<ChatResponse>;
}

export const chatRagProvider: ChatRagProvider = {
  async sendMessage() {
    return {
      text: 'AI assistant is not connected yet. Connect your RAG provider in ragAdapter.ts to enable replies.',
    };
  },
};
