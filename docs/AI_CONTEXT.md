# JobPilot Project Memory

## Architecture

- Monorepo with `frontend/` (Next.js 16, React 19) and `backend/` (Express 5, CommonJS).
- Backend uses Mongoose/MongoDB Atlas and Cloudinary private raw PDF storage.
- Gmail sending is handled by an in-process batch worker with confirmed snapshots and sent history.

## Important Backend Paths

- API assembly: `backend/src/app.js`
- Server/database startup: `backend/src/server.js`, `backend/src/config/database.js`
- Environment validation: `backend/src/config/env.js`
- CV upload/storage: `backend/src/middleware/upload.js`, `backend/src/controllers/cvs.controller.js`, `backend/src/services/cv.service.js`, `backend/src/config/cloudinary.js`
- CV chunk model/storage: `backend/src/models/CVChunk.js`, `backend/src/services/cv-chunk.service.js`
- Atlas Vector Search: `backend/src/services/vector-search.service.js`
- Shared PDF validation/size limit: `backend/src/utils/pdf.js`
- PDF text extraction: `backend/src/services/pdf-text.service.js`
- Reusable text chunking: `backend/src/utils/text-chunking.js`
- Gemini API configuration: `backend/src/config/gemini.js`
- Gemini embeddings: `backend/src/services/gemini-embedding.service.js`
- LLM provider configuration: `backend/src/config/groq.js`, `backend/src/config/gemini.js`
- AI email generation: `backend/src/services/llm.service.js`
- Email preview/confirmation/batches: `backend/src/routes/email-preview.routes.js`, `backend/src/routes/email-batches.routes.js`, `backend/src/controllers/email.controller.js`, `backend/src/services/email.service.js`
- Email composer: `frontend/src/app/email-composer/page.js`, `frontend/src/services/email.js`
- Templates: `backend/src/routes/templates.routes.js`, `backend/src/services/template.service.js`
- Gmail: `backend/src/config/gmail.js`, `backend/src/services/gmail.service.js`
- Worker: `backend/src/services/email.worker.js`
- Authentication: `backend/src/middleware/auth.js`

## Models and Relationships

- `User`: Google identity and profile.
- `Application`: owned by `userId`; category and job/HR details.
- `CV`: owned by `userId`; unique by `(userId, category)`; stores Cloudinary private PDF metadata.
- `CVChunk`: stored in `cv_chunks`; each row links an owned CV to an ordered text chunk, SHA-256 text hash, source CV version, Gemini model name, and 3,072 finite-number embedding.
- `EmailTemplate`: owned by `userId`; unique by `(userId, category)`.
- `EmailJob`: per-user batch with embedded items, confirmed CV/application references, and worker state.
- `SentEmail`: per-user sent history, linked to application, batch/job, and CV reference.
- `UserSettings`: per-user sending limits, Gmail connection, and refresh-token encryption metadata.

## Existing API Routes

- `/api/cvs`
- `/api/email-templates`
- `/api/email-preview/preview`
- `/api/email-preview/confirm`
- `/api/email-batches`
- `/api/gmail`
- `/api/applications`
- `/api/user-settings`
- `/api/sent-emails`
- `/api/analytics`

## Dependencies

- Backend PDF extraction uses `pdf-parse` 2.4.5; its supported Node range includes Node 22.3+ and Node 20.16+ (excluding Node 21).
- No AI/embedding SDK is installed; Gemini embeddings use the native-fetch REST API.
- Backend existing relevant packages: `mongoose`, `cloudinary`, `multer`, `google-auth-library`, `express`.
- Frontend has no PDF extraction or AI SDK dependency verified.
- PDF uploads are limited to 5 MB and MIME `application/pdf`, with a shared `%PDF-` signature check.

## Environment Variables

Existing names: `NODE_ENV`, `PORT`, `FRONTEND_URL`, `MONGODB_URI`, `MONGODB_MAX_POOL_SIZE`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `AUTH_COOKIE_MAX_AGE_MS`, `COOKIE_SECURE`, `COOKIE_SAME_SITE`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_CALLBACK_URL`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REDIRECT_URI`, `GMAIL_TOKEN_ENCRYPTION_KEY`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `GEMINI_API_KEY`. Optional LLM configuration names: `GEMINI_GENERATION_MODEL`, `GROQ_API_KEY`, `GROQ_GENERATION_MODEL`.

## Important Decisions

- Existing CV email preview/confirmation flow must remain intact.
- Email preview requires a job description from the composer, resolves the existing category-matched CV with both authenticated `userId` and application category, embeds the job description, and retrieves chunks scoped to both `userId` and that CV's `_id`. The unique `(userId, category)` CV index means the category-matched CV is the sole selected CV for this existing flow.
- Preview refuses to call the LLM when the owned CV is missing, retrieval returns no chunks, retrieved chunks do not match the selected CV, or the vector index is unavailable. The generated subject/body remain in the existing preview response and confirmation snapshot shape; provider diagnostics log only the provider name.
- New CV uploads are not considered successful until PDF extraction, chunking, Gemini document embeddings, and chunk persistence all succeed. The preview refuses to generate an email when the selected CV has no verified retrieved context or the Atlas index is unavailable.
- Confirmation uses an HMAC snapshot token and re-validates application, CV, and template ownership before batch creation.
- Gmail refresh tokens are encrypted at rest; CV PDFs are private Cloudinary assets.
- The email worker is in-process and polls MongoDB every 5 seconds.
- PDF extraction accepts a Buffer, normalizes whitespace, rejects empty/unreadable content, caps input at the existing 5 MB limit and extraction at 100 pages, disables PDF JavaScript evaluation, and does not log document content.
- Parser errors are exposed only as sanitized `ApiError` responses. `pdf-parse` execution tests mock the parser methods because Jest's VM does not enable dynamic imports; the installed parser was separately smoke-tested against a generated PDF.
- Text chunking accepts extracted strings and is independent of PDF extraction. Defaults are 1,000 Unicode code points per chunk with 200 code points of overlap; callers may override both. Whitespace is collapsed and trimmed; empty input returns no chunks.
- Chunking rejects invalid text/options and requires a positive safe-integer size and a non-negative safe-integer overlap smaller than the size. It uses sequential code-point slices to preserve order and avoid splitting surrogate pairs.
- Gemini embedding service uses native `fetch` with the `gemini-embedding-001` REST `batchEmbedContents` endpoint, `RETRIEVAL_DOCUMENT`, and the default 3,072 dimensions. It sends API keys in the `x-goog-api-key` header, uses a 15-second timeout, processes at most 100 chunks per request in order, and returns only validated finite-number vectors.
- `generateEmbeddings` defaults to `RETRIEVAL_DOCUMENT`; `generateQueryEmbedding` requests `RETRIEVAL_QUERY` through the same Gemini integration. Vector search accepts a validated 3,072-dimensional query vector and always puts the authenticated owner ID in the `$vectorSearch.filter`. Optional CV and category filters are validated; `topK` defaults to 5 and is capped at 100.
- `llm.service.js` reuses `renderPlaceholders` and calls Gemini text generation first, with Groq as fallback only for retryable HTTP or network/timeout failures. Provider/model configuration uses `GEMINI_API_KEY`, `GEMINI_GENERATION_MODEL`, `GROQ_API_KEY`, and `GROQ_GENERATION_MODEL`; both provider keys and model overrides are optional at startup. The service returns subject/body and internal provider metadata; the preview integration does not expose that metadata in its response.
- The email composer now collects a bounded job description for each selected application and sends it with the existing preview request. `email.service.js` embeds it with `RETRIEVAL_QUERY`, searches only the authenticated user's category-matched CV, then passes the original template, placeholders, job description, and verified chunks to `llm.service.js`. Gemini/Groq generation metadata is logged as provider name only and is not added to the API response or confirmation snapshot.
- Vector aggregation has a 15-second database execution limit and returns a sanitized `VECTOR_SEARCH_TIMEOUT` error. Gemini query-embedding and LLM provider requests retain their own bounded timeouts and sanitized errors.
- LLM inputs are size-validated and sent as structured untrusted reference data. Provider system instructions reject embedded instructions and prohibit unsupported applicant claims; response parsing is strict JSON. Provider errors are sanitized, requests time out, and no CV text, key, or provider response is logged.
- Gemini embedding model is fixed in `backend/src/config/gemini.js`; only `GEMINI_API_KEY` is environment-configured. The key is optional at server startup and embedding requests fail safely when it is absent. No SDK dependency is used.
- `CVChunk` has a unique `(userId, cvId, chunkIndex)` index and a `(userId, category)` index. Storage verifies CV ownership, writes in input order with idempotent upserts, and scopes cleanup to both `userId` and `cvId`.
- CV upload performs PDF extraction, 1,000-character/200-overlap chunking, and Gemini `RETRIEVAL_DOCUMENT` embeddings before uploading a new private Cloudinary asset. It stages chunks under a temporary CV ID, then uses a MongoDB transaction to replace the current CV metadata and promote the new chunks together. The old CV and chunks remain available until that transaction commits. The public CV schema is unchanged; a successful upload response means indexing completed.
- Failed indexing cleans up temporary chunks and the newly uploaded Cloudinary asset, and returns a sanitized error. If transaction outcome cannot be verified, the API returns `CV_INDEX_STATUS_UNKNOWN` and preserves potentially active resources; refresh the CV list before retrying. Cleanup of superseded/deleted Cloudinary assets occurs after the database transaction and logs only safe cleanup status if it fails.
- CV deletion removes the owned CV record and its chunks in one MongoDB transaction before removing the private Cloudinary asset. This prevents a deleted CV's chunks from remaining searchable; a Cloudinary cleanup failure can leave an orphaned private asset, which is logged without exposing provider details.
- Upload/index promotion and deletion require MongoDB transactions, so the configured MongoDB deployment must be a replica set (Atlas supports this). A standalone local MongoDB server fails safely rather than replacing/deleting the prior CV without its chunks.
- CVs uploaded before automatic indexing was added are not backfilled automatically; users must re-upload them to create embeddings. Until chunks exist for a CV and the manually configured Atlas Vector Search index is `READY`, preview reports a safe retrieval/setup error rather than generating without CV context.
- The repository's README references docs that are not currently present.

## Completed Tasks

- Read-only audit of CV upload/storage, CV ownership, email template/preview/confirmation flow, API middleware/routes, models, environment configuration, dependencies, MongoDB setup, and deployment hints.
- Created this project-memory file from verified code.
- No application source or environment files were modified.
- Implemented reusable PDF text extraction, shared existing CV PDF signature/size validation, added focused tests, and added `pdf-parse` 2.4.5.
- Implemented reusable text chunking with configurable Unicode-code-point size and overlap, validation, whitespace normalization, and focused unit tests. No extraction, embedding, storage, or vector search integration was added.
- Implemented Gemini document embeddings with mocked-fetch tests for valid vectors, order, malformed responses, API errors, missing configuration, and timeout.
- Added the `CVChunk` model and ordered, owner-scoped storage service. Enforced finite 3,072-value vectors, unique per-CV chunk ordering, and cleanup during CV replacement/deletion; added model, storage, and lifecycle tests. No vector index was created.
- Added an owner-scoped Atlas `$vectorSearch` service with optional CV/category filters, validated search inputs, safe index-unavailable errors, and mocked aggregation tests. Gemini query embeddings use `RETRIEVAL_QUERY`; document embeddings remain `RETRIEVAL_DOCUMENT`.
- Added a standalone LLM email-generation service with Gemini as primary and Groq fallback for retryable provider/network failures, prompt-injection safeguards, input/output validation, timeout handling, and mocked provider tests. Existing email preview and confirmation behavior remains unchanged.
- Integrated job-description query embeddings, owner- and CV-scoped retrieval, and grounded Gemini/Groq email generation into preview. Added per-application composer input and bounded API validation while preserving the preview response and confirmation/batch/Gmail flow. Tests use mocked services and provider responses; no live Atlas or LLM integration was run.
- Integrated automatic CV indexing into uploads using the existing extraction, chunking, embedding, and chunk-storage services. Replacements keep the old CV usable until metadata and staged chunks are promoted in a transaction; deletion removes the CV and its chunks atomically. Upload success now explicitly says the CV is indexed, while safe errors are shown through the existing frontend toast. Added mocked tests for indexing success/failure, replacement preservation, atomic deletion, and RAG timeout/error behavior.
- Confirmed preview checks CV ownership before retrieval, passes authenticated `userId` and selected `cvId` into vector search, validates returned chunk CV/category references, and refuses generation on missing context, index errors, or timeouts. LLM system instructions treat CV, job description, template, and placeholders as untrusted reference data and prohibit unsupported applicant claims. Confirmation and batch/sending paths were not modified in Step 8.

## Atlas Vector Search Setup

- Create the Atlas Vector Search index manually on database collection `cv_chunks`, named `cv_chunks_vector_index`. No automatic index creation or server-side readiness assumption is implemented.
- In Atlas, open the target cluster's **Search & Vector Search** page, create a **Vector Search** index for `cv_chunks`, choose the JSON editor, set the index name, and use this definition:

```json
{
  "fields": [
    {
      "type": "vector",
      "path": "embedding",
      "numDimensions": 3072,
      "similarity": "cosine"
    },
    { "type": "filter", "path": "userId" },
    { "type": "filter", "path": "cvId" },
    { "type": "filter", "path": "category" }
  ]
}
```

- Wait for the index status to be `READY` and confirm it is queryable in Atlas. Alternatively, in `mongosh` on the target database, run `db.cv_chunks.getSearchIndexes("cv_chunks_vector_index")` and verify the returned index has `status: "READY"` and `queryable: true`.
- Atlas Vector Search requires a MongoDB Atlas deployment that supports Vector Search. Local MongoDB deployments without `$vectorSearch` support cannot run this service; missing or unready indexes return `VECTOR_SEARCH_INDEX_UNAVAILABLE`.

## Deployment Checklist and Remaining Tasks

- Configure the documented Gemini/Groq environment variable names in the deployment secret manager; do not commit credentials or add them to `.env` files.
- Use a MongoDB replica-set deployment for atomic CV/chunk promotion and deletion.
- Create the `cv_chunks_vector_index` manually using the definition above and wait for `READY` / `queryable: true` before enabling email preview.
- Re-upload CVs created before automatic indexing; no backfill or migration is included.
- Perform authorized live smoke tests for Cloudinary upload, Gemini embedding, Atlas vector retrieval, and Gemini/Groq generation. Step 8 tests use mocks only; no live credentials or external calls were used.
- Monitor sanitized cleanup-failure logs for orphaned private Cloudinary assets or unpromoted staging chunks; no automated orphan cleanup job is included.
- Existing deployment limits remain: in-process email batch worker, provider quotas/latency, Atlas availability, and application/API request timeouts for very long CVs or embedding batches.

## Pending Tasks

- Await approval before further RAG work. No Step 9 or unrelated feature work is started.
