export function getOllamaConfig() {
  const modelId = process.env.LVJI_OLLAMA_MODEL?.trim();
  if (!modelId) return null;

  return {
    modelId,
    baseUrl: "http://127.0.0.1:11434/v1",
    apiKey: "ollama",
  };
}
