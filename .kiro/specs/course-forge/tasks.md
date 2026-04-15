# Implementation Plan: OpenPath (course-forge)

## Overview

Implement OpenPath as a serverless learning platform on AWS. The plan is sequenced for a 24-hour hackathon: shared types and utilities first, then backend Lambdas (each wired to API Gateway), then the React frontend, and finally integration wiring. Property-based tests and unit tests are interleaved close to the code they validate.

## Tasks

- [x] 1. Project scaffolding and shared infrastructure
  - [x] 1.1 Initialize monorepo with TypeScript, Vitest, and fast-check
    - Create root `package.json` with workspaces: `packages/shared`, `packages/lambdas`, `packages/frontend`
    - Configure `tsconfig.json` (base + per-package extends) targeting ES2022 / Node 20
    - Install Vitest and fast-check as dev dependencies
    - Add `vitest.config.ts` at root
    - _Requirements: All (foundational setup)_

  - [x] 1.2 Define shared TypeScript types and interfaces
    - Create `packages/shared/src/types.ts` with all entity interfaces: `Resource`, `Course`, `Module`, `Quiz`, `Question`, `QuizAttempt`, `ChatMessage`, `ProgressRecord`, `SearchResult`
    - Create `packages/shared/src/api-types.ts` with request/response types for all 7 API endpoints
    - Create `packages/shared/src/constants.ts` with DynamoDB key prefixes, TTL duration (24h), content types enum, error codes enum
    - _Requirements: 1.4, 2.1, 3.1, 3.3, 4.1, 5.4, 6.1_

  - [x] 1.3 Implement shared pure utility functions
    - Create `packages/shared/src/utils.ts` with:
      - `filterFreeResources(resources)` — filters to freely accessible resources only
      - `mapRawToResource(raw)` — maps raw search API result to `Resource`, throws if required fields missing
      - `groupByContentType(resources)` — partitions resources by content type
      - `calculateTotalTime(resources)` — sums `estimatedMinutes` for selected resources
      - `canBuildCourse(selectedCount)` — returns true iff count ≥ 2
      - `calculateScore(answers, correctAnswers)` — (correct / total) × 100
      - `shouldRecommendReview(score)` — true iff score < 60
      - `calculateModuleCompletion(completed, total)` — (completed / total) × 100
      - `calculateCourseCompletion(completedResources, totalResources)` — (completed / total) × 100
      - `isModuleComplete(completedCount, totalCount)` — true iff equal
      - `buildConversationHistory(messages, newMessage)` — appends new message, returns ordered array
      - `validateQuizQuestionCount(count)` — true iff 3 ≤ count ≤ 5
    - _Requirements: 1.3, 1.4, 2.1, 2.3, 2.4, 2.5, 3.5, 4.1, 4.3, 4.5, 5.3, 6.1, 6.2, 6.4_

  - [ ]* 1.4 Write property tests for shared utility functions (Properties 1-5, 8-12)
    - **Property 1: Free resource filter** — generate resources with random free/paid status, verify output is subset of input containing only free items. **Validates: Requirement 1.3**
    - **Property 2: Resource data completeness** — generate raw results with random fields, verify mapper produces complete objects or rejects. **Validates: Requirement 1.4**
    - **Property 3: Resource grouping by content type** — generate resource lists with random types, verify partition correctness (same type per group, no loss/duplication). **Validates: Requirement 2.1**
    - **Property 4: Total estimated time calculation** — generate resources with random positive times, verify sum equals arithmetic total. **Validates: Requirements 2.3, 3.5**
    - **Property 5: Build course selection validation** — generate random counts 0-50, verify enabled iff ≥ 2. **Validates: Requirements 2.4, 2.5**
    - **Property 8: Quiz question count invariant** — generate random counts, verify `validateQuizQuestionCount` returns true iff 3 ≤ n ≤ 5. **Validates: Requirement 4.1**
    - **Property 9: Deterministic quiz scoring** — generate random quizzes and answers, verify score = (correct / total) × 100. **Validates: Requirement 4.3**
    - **Property 10: Quiz recommendation threshold** — generate random scores 0-100, verify recommendation present iff score < 60. **Validates: Requirement 4.5**
    - **Property 11: Conversation history ordering** — generate random message sequences, verify ordering and length = prior + 1. **Validates: Requirement 5.3**
    - **Property 12: Progress calculation and module completion** — generate random completion states, verify percentages and module-complete flag. **Validates: Requirements 6.1, 6.2, 6.4**

  - [ ]* 1.5 Write unit tests for shared utility functions
    - Test `filterFreeResources` with specific free/paid/freemium examples
    - Test `mapRawToResource` with valid and incomplete raw data
    - Test `groupByContentType` with known resource lists
    - Test `calculateScore` with edge cases (0%, 100%, partial)
    - Test `shouldRecommendReview` at boundary (59, 60, 61)
    - Test `buildConversationHistory` with empty and multi-message histories
    - _Requirements: 1.3, 1.4, 2.1, 4.3, 4.5, 5.3_

- [x] 2. Checkpoint — Shared layer complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 3. DynamoDB and S3 infrastructure
  - [x] 3.1 Create DynamoDB table definition and helper module
    - Create `packages/lambdas/src/db.ts` with:
      - DynamoDB DocumentClient initialization
      - Helper functions: `putItem`, `getItem`, `queryItems`, `updateItem` wrapping single-table key patterns
      - Key builder functions: `sessionPK`, `searchPK`, `courseSK`, `modulePK`, `quizSK`, `progressSK`, `chatSK`
      - TTL calculator (current epoch + 24h)
    - _Requirements: 6.3 (session persistence), all data storage needs_

  - [x] 3.2 Create S3 helper module
    - Create `packages/lambdas/src/s3.ts` with:
      - S3 client initialization
      - `putResourceSummary(sessionId, courseId, resourceId, summary)` — writes JSON to `<sessionId>/<courseId>/<resourceId>.json`
      - `getResourceSummary(sessionId, courseId, resourceId)` — reads and parses JSON
      - `getAllResourceSummaries(sessionId, courseId)` — lists and reads all summaries for a course
    - _Requirements: 5.1 (AI tutor ingestion), 4.1 (quiz generation from content)_

  - [x] 3.3 Create Bedrock client helper module
    - Create `packages/lambdas/src/bedrock.ts` with:
      - Bedrock Runtime client initialization (Nova Pro model ID)
      - `converse(systemPrompt, messages, maxTokens)` — wraps Converse API call with timeout and retry (max 2 retries, exponential backoff)
      - `converseAndParseJSON(systemPrompt, messages, maxTokens)` — calls converse, parses response as JSON, retries once on parse failure
    - _Requirements: All AI-powered features (1.1, 3.1, 4.1, 4.3, 5.2)_

- [x] 4. Backend Lambda functions
  - [x] 4.1 Implement `searchResources` Lambda
    - Create `packages/lambdas/src/handlers/searchResources.ts`
    - Validate `x-session-id` header and `topic` body field (1-200 chars)
    - Call web search API (Tavily/SerpAPI) with the topic
    - Pass raw results through Bedrock to enrich metadata and filter free resources using `filterFreeResources` and `mapRawToResource`
    - Store each resource in DynamoDB (`SEARCH#<searchId>` / `RESOURCE#<resourceId>`)
    - Create/update session record with TTL
    - Return response matching `POST /search` contract
    - Handle errors: `INVALID_SESSION`, `INVALID_TOPIC`, `NO_RESOURCES_FOUND`, `AI_TIMEOUT`, `SEARCH_API_ERROR`
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5_

  - [x] 4.2 Implement `buildCourse` Lambda
    - Create `packages/lambdas/src/handlers/buildCourse.ts`
    - Validate `searchId` and `selectedResourceIds` (≥ 2 required)
    - Fetch selected resources from DynamoDB
    - Send resources to Bedrock with prompt to structure into modules (group by subtopic, sequence foundational → advanced)
    - Parse Bedrock response into course/module structure using shared types
    - Validate course structure (Property 6: non-empty title, description, modules; Property 7: all resources assigned)
    - Scrape/summarize each resource via Bedrock and store summaries in S3
    - Persist course, modules, and module-resource links in DynamoDB
    - Return response matching `POST /courses` contract
    - Handle errors: `INSUFFICIENT_SELECTION`, `SEARCH_NOT_FOUND`, `AI_TIMEOUT`
    - _Requirements: 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 5.1_

  - [ ]* 4.3 Write property tests for course structure validation (Properties 6-7)
    - **Property 6: Course structure validity** — generate random course structures, verify non-empty title/description/modules and each module has title/objective/resources. **Validates: Requirements 3.1, 3.3**
    - **Property 7: Resource-module assignment integrity** — generate random resource sets and module assignments, verify every resource appears in exactly one module. **Validates: Requirement 3.2**

  - [x] 4.4 Implement `generateQuiz` Lambda
    - Create `packages/lambdas/src/handlers/generateQuiz.ts`
    - Validate `courseId` and `resourceId`
    - Fetch resource summary from S3
    - Send summary to Bedrock with prompt to generate 3-5 mixed-type questions (multiple choice, true/false, short answer)
    - Parse and validate quiz (question count 3-5, all required fields present)
    - Store quiz in DynamoDB (`COURSE#<courseId>` / `QUIZ#<resourceId>`)
    - Return response matching `POST /quizzes` contract (strip correct answers from response)
    - Handle errors: `COURSE_NOT_FOUND`, `RESOURCE_NOT_FOUND`, `AI_TIMEOUT`, `AI_PARSE_ERROR`
    - _Requirements: 4.1, 4.2_

  - [x] 4.5 Implement `scoreQuiz` Lambda
    - Create `packages/lambdas/src/handlers/scoreQuiz.ts`
    - Validate `quizId` and `answers` array
    - Fetch quiz from DynamoDB (includes correct answers)
    - Calculate score using `calculateScore` from shared utils
    - Send answers + correct answers to Bedrock for explanation generation
    - Determine recommendation using `shouldRecommendReview`
    - Store quiz attempt in DynamoDB
    - Update progress record for the resource
    - Return response matching `POST /quizzes/{quizId}/submit` contract
    - Handle errors: `QUIZ_NOT_FOUND`, `AI_TIMEOUT`
    - _Requirements: 4.3, 4.4, 4.5_

  - [x] 4.6 Implement `chatTutor` Lambda
    - Create `packages/lambdas/src/handlers/chatTutor.ts`
    - Validate `courseId` and `message`
    - Fetch all resource summaries from S3 for the course
    - Fetch chat history from DynamoDB for the course
    - Build system prompt with all resource summaries injected as context
    - Build conversation history using `buildConversationHistory`
    - Call Bedrock Converse API with system prompt + full message history
    - Parse response, extract citations (resource titles referenced)
    - Store user message and assistant response in DynamoDB
    - Return response matching `POST /chat` contract
    - Handle errors: `COURSE_NOT_FOUND`, `AI_TIMEOUT`, `AI_THROTTLED`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

  - [x] 4.7 Implement `progressTracker` Lambda
    - Create `packages/lambdas/src/handlers/progressTracker.ts`
    - Handle `GET /courses/{courseId}/progress`:
      - Fetch course, modules, module-resources, and progress records from DynamoDB
      - Calculate per-module and overall completion using shared utils
      - Return response matching `GET /courses/{courseId}/progress` contract
    - Handle `POST /courses/{courseId}/resources/{resourceId}/complete`:
      - Mark resource as completed in DynamoDB progress record
      - Update module `completedCount` and course `completedResources`
      - Calculate updated percentages using `calculateModuleCompletion` and `calculateCourseCompletion`
      - Check `isModuleComplete` and update module status
      - Return response matching `POST .../complete` contract
    - Handle errors: `COURSE_NOT_FOUND`, `RESOURCE_NOT_FOUND`
    - _Requirements: 6.1, 6.2, 6.3, 6.4_

  - [ ]* 4.8 Write unit tests for Lambda handlers
    - Mock AWS SDK clients (DynamoDB, S3, Bedrock) using Vitest mocks
    - Test `searchResources`: valid search, empty results, invalid topic
    - Test `buildCourse`: valid build, insufficient selection, Bedrock parse error
    - Test `generateQuiz`: valid generation, resource not found
    - Test `scoreQuiz`: correct scoring, boundary scores (59/60)
    - Test `chatTutor`: valid chat, citation extraction, empty history
    - Test `progressTracker`: mark complete, module completion trigger, percentage calculations
    - _Requirements: 1.1-1.5, 3.1-3.5, 4.1-4.5, 5.1-5.5, 6.1-6.4_

- [x] 5. Checkpoint — Backend complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. API Gateway configuration
  - [x] 6.1 Create API Gateway REST API definition
    - Create `packages/lambdas/src/api-gateway.ts` (or SAM/CDK template) defining:
      - `POST /search` → `searchResources` Lambda
      - `POST /courses` → `buildCourse` Lambda
      - `POST /quizzes` → `generateQuiz` Lambda
      - `POST /quizzes/{quizId}/submit` → `scoreQuiz` Lambda
      - `POST /chat` → `chatTutor` Lambda
      - `GET /courses/{courseId}/progress` → `progressTracker` Lambda
      - `POST /courses/{courseId}/resources/{resourceId}/complete` → `progressTracker` Lambda
    - Configure CORS headers for Amplify domain
    - Configure `x-session-id` header passthrough
    - _Requirements: All (API routing)_

- [x] 7. Frontend React application
  - [x] 7.1 Initialize React app with routing and API client
    - Create `packages/frontend/` with Vite + React + TypeScript
    - Set up React Router with routes: `/` (search), `/catalog/:searchId`, `/course/:courseId`, `/course/:courseId/resource/:resourceId`, `/course/:courseId/quiz/:quizId`
    - Create `src/api/client.ts` — API client with `x-session-id` header injection, error handling wrapper, loading state management
    - Create `src/hooks/useSession.ts` — generates/retrieves `sessionId` from `localStorage`
    - _Requirements: All (frontend foundation)_

  - [x] 7.2 Implement TopicSearchPage
    - Create `src/pages/TopicSearchPage.tsx`
    - Text input with validation (1-200 chars)
    - Submit button calls `POST /search`
    - Loading spinner with "Searching..." message (up to 30s)
    - Error handling: show suggestions on `NO_RESOURCES_FOUND`, retry on timeout
    - Navigate to catalog page on success
    - _Requirements: 1.1, 1.5_

  - [x] 7.3 Implement ResourceCatalogPage
    - Create `src/pages/ResourceCatalogPage.tsx`
    - Display resources grouped by content type (video, article, etc.)
    - Each resource card shows: title, source, estimated time, description
    - Checkbox selection per resource
    - Running total of estimated time for selected resources (uses `calculateTotalTime`)
    - "Build Course" button enabled only when ≥ 2 selected (uses `canBuildCourse`)
    - Prompt message when attempting to build with < 2 selected
    - On "Build Course" click: call `POST /courses`, navigate to course view
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

  - [x] 7.4 Implement CourseViewPage with ProgressBar
    - Create `src/pages/CourseViewPage.tsx`
    - Fetch and display course structure: modules in order, resources within each module
    - ProgressBar component at top showing overall completion percentage
    - Per-module progress indicators
    - Each resource shows: title, content type, estimated time, completion status, quiz score (if taken)
    - Click resource → navigate to ResourceDetailPage
    - ChatPanel sidebar (implemented in 7.6)
    - Poll or refresh progress via `GET /courses/{courseId}/progress`
    - _Requirements: 3.1, 3.3, 3.4, 6.1, 6.2, 6.4_

  - [x] 7.5 Implement ResourceDetailPage and QuizPage
    - Create `src/pages/ResourceDetailPage.tsx`
      - Display resource title, description, and link/embed to external content
      - "Mark Complete" button → calls `POST /courses/{courseId}/resources/{resourceId}/complete`, then triggers quiz generation
    - Create `src/pages/QuizPage.tsx`
      - Render 3-5 questions with appropriate input types (radio for MC, toggle for T/F, text for short answer)
      - Submit button → calls `POST /quizzes/{quizId}/submit`
      - Display results: per-question correct/incorrect, correct answer, explanation
      - Show recommendation message if score < 60%
      - "Back to Course" navigation
    - _Requirements: 4.1, 4.2, 4.3, 4.5, 6.1_

  - [x] 7.6 Implement ChatPanel
    - Create `src/components/ChatPanel.tsx`
    - Persistent sidebar on CourseViewPage
    - Text input for messages
    - Message history display (user and assistant messages)
    - Show citations inline (resource title links)
    - Handle "outside course material" responses gracefully
    - Loading indicator while waiting for AI response
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

  - [ ]* 7.7 Write unit tests for frontend components
    - Test TopicSearchPage: input validation, loading state, error display
    - Test ResourceCatalogPage: grouping display, selection toggle, total time update, build button enable/disable
    - Test QuizPage: question rendering, answer submission, result display, recommendation message
    - Test ChatPanel: message display, citation rendering, loading state
    - Test ProgressBar: percentage display, module completion indicators
    - _Requirements: 1.1, 1.5, 2.1-2.5, 4.1-4.5, 5.2-5.4, 6.1-6.2_

- [x] 8. Checkpoint — Frontend complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. Integration and wiring
  - [x] 9.1 Wire frontend to backend API
    - Update `src/api/client.ts` with actual API Gateway base URL
    - Verify all API calls use correct request/response shapes from shared types
    - Add error toast notifications for network failures
    - Add session expiry detection (404 on course endpoints → prompt new session)
    - Handle `localStorage` quota exceeded gracefully
    - _Requirements: All (end-to-end connectivity)_

  - [x] 9.2 Create deployment configuration
    - Create SAM template or CDK stack for:
      - DynamoDB table (`OpenPathTable`) with PK/SK keys and GSI1
      - S3 bucket for resource summaries with lifecycle rule (24h expiry)
      - 6 Lambda functions with IAM roles (DynamoDB, S3, Bedrock access)
      - API Gateway REST API with all routes and CORS
    - Create Amplify hosting configuration for React SPA
    - Add environment variables: table name, bucket name, Bedrock model ID, web search API key
    - _Requirements: All (deployment infrastructure)_

  - [ ]* 9.3 Write integration tests
    - Test search → catalog → build course flow end-to-end
    - Test mark complete → quiz generation → quiz submission → scoring flow
    - Test chat with context from multiple resources
    - Test progress updates across multiple resource completions
    - _Requirements: 1.1-1.5, 3.1-3.5, 4.1-4.5, 5.1-5.5, 6.1-6.4_

- [x] 10. Final checkpoint — All tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for faster MVP
- Each task references specific requirements for traceability
- Checkpoints ensure incremental validation
- Property tests validate universal correctness properties from the design document
- The shared utility layer (task 1) is tested independently before Lambdas consume it
- Frontend tasks can begin as soon as shared types are defined (task 1.2), even before backend is complete, by mocking API responses
