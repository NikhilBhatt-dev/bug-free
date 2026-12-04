const GROQ_GENERATION_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_GROQ_GENERATION_MODEL = "llama-3.3-70b-versatile";

function getGroqApiKey() {
  return process.env.GROQ_API_KEY?.trim();
}

function getGroqGenerationModel() {
  return (
    process.env.GROQ_GENERATION_MODEL?.trim() || DEFAULT_GROQ_GENERATION_MODEL
  );
}

module.exports = {
  GROQ_GENERATION_URL,
  getGroqApiKey,
  getGroqGenerationModel,
};
