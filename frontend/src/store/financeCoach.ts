// Its conversations and state; the chat itself is the same for every module (see moduleChat.ts).

import { api } from "../lib/bridge";
import { createModuleChat } from "./moduleChat";

export const useFinanceCoach = createModuleChat({
  module: "finanzas",
  context: () => api.finCoachContext(),
  stream: (id, history, question) => api.finCoachChatStream(id, history, question),
  cancel: (id) => api.finCoachChatCancel(id),
  list: () => api.finCoachConversations(),
  get: (id) => api.finCoachConversationGet(id),
  save: (id, messages, model, title) => api.finCoachConversationSave(id, messages, model, title),
  rename: (id, title) => api.finCoachConversationRename(id, title),
  remove: (id) => api.finCoachConversationDelete(id),
  title: (id, question, answer) => api.finCoachAiTitle(id, question, answer),
});
