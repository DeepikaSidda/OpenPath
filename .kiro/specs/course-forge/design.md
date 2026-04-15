# Design Document — OpenPath (course-forge)

## Overview

OpenPath is a serverless, session-based learning platform that lets a student type a topic, discover free internet resources, hand-pick which ones to study, and receive a structured course with per-resource quizzes and an AI tutor grounded in the chosen material. The entire system runs on AWS with no authentication — all state lives in browser `localStorage` with DynamoDB as the server-side session store.

### Key Design Decisions

1. **Lambda + Bedrock for all AI work** — A single Bedrock model (Amazon Nova Pro via the Converse API) handles resource discovery, course structuring, quiz generation, and tutoring. Nova Pro is chosen for speed, cost, and native AWS availability within a hackathon budget.
2. **Web search via Lambda action group** — Resource discovery calls a web-search API (e.g., Tavily or SerpAPI) from a Lambda function, then passes results through Bedrock to filter and enrich metadata. No Bedrock Agent or Knowledge Base is needed for the search step.
3. **In-prompt RAG for the AI Tutor** — Instead of provisioning a Bedrock Knowledge Base (too slow to set up per session), the tutor Lambda fetches scraped resource summaries from S3, injects them into the system prompt, and uses the Converse API with conversation history. This keeps the hackathon scope tight.
4. **Single DynamoDB table** — All entities (sessions, courses, modules, resources, quizzes, progress) share one table using a composite key pattern (`PK` / `SK`).
5. **Amplify-hosted React SPA** — The frontend is a React app deployed via AWS Amplify. It stores the `sessionId` in `localStorage` and calls API Gateway endpoints.
6. **No authentication** — A UUID `sessionId` is generated client-side on first visit and sent as a header on every request.

### High-Level Flow

```
Student types topic
       │
       ▼
  POST /search  ──► Lambda: calls web-search API + Bedrock to enrich
       │
       ▼
  Resource Catalog displayed (frontend)
       │
  Student picks resources
       │
       ▼
  POST /courses  ──► Lambda: Bedrock structures into modules
       │
       ▼
  Course view (frontend)
       │
  Student completes a resource → POST /quizzes
       │
       ▼
  Lambda: Bedrock generates quiz from resource content
       │
       ▼
  Student answers → POST /quizzes/:id/submit
       │
       ▼
  Lambda: Bedrock scores answers
       │
  At any time → POST /chat
       │
       ▼
  Lambda: Bedrock answers using all resource summaries as context
```

## Architecture

```mermaid
graph TB
    subgraph "Client (Browser)"
        SPA["React SPA<br/>(Amplify Hosting)"]
        LS["localStorage<br/>sessionId + cache"]
    end

    subgraph "API Layer"
        APIGW["API Gateway<br/>(REST)"]
    end

    subgraph "Compute"
        SearchLambda["searchResources<br/>Lambda"]
        CourseLambda["buildCourse<br/>Lambda"]
        QuizLambda["generateQuiz<br/>Lambda"]
        ScoreLambda["scoreQuiz<br/>Lambda"]
        ChatLambda["chatTutor<br/>Lambda"]
        ProgressLambda["progressTracker<br/>Lambda"]
    end

    subgraph "AI"
        Bedrock["Amazon Bedrock<br/>Nova Pro<br/>(Converse API)"]
    end

    subgraph "Data"
        DDB["DynamoDB<br/>(single table)"]
        S3["S3 Bucket<br/>(resource summaries)"]
    end

    subgraph "External"
        WebSearch["Web Search API<br/>(Tavily / SerpAPI)"]
    end

    SPA --> APIGW
    APIGW --> SearchLambda
    APIGW --> CourseLambda
    APIGW --> QuizLambda
    APIGW --> ScoreLambda
    APIGW --> ChatLambda
    APIGW --> ProgressLambda

    SearchLambda --> WebSearch
    SearchLambda --> Bedrock
    CourseLambda --> Bedrock
    CourseLambda --> DDB
    QuizLambda --> Bedrock
    QuizLambda --> S3
    ScoreLambda --> Bedrock
    ScoreLambda --> DDB
    ChatLambda --> Bedrock
    ChatLambda --> S3
    ChatLambda --> DDB
    ProgressLambda --> DDB

    SearchLambda --> DDB
    QuizLambda --> DDB
```

### Component Responsibilities

| Component | Responsibility |
|---|---|
| React SPA | UI rendering, session management, API calls, local caching |
| API Gateway | REST routing, request validation, CORS |
| searchResources Lambda | Calls web-search API, enriches results via Bedrock, stores in DDB |
| buildCourse Lambda | Sends selected resources to Bedrock for structuring, persists course |
| generateQuiz Lambda | Fetches resource summary from S3, generates quiz via Bedrock |
| scoreQuiz Lambda | Sends student answers + correct answers to Bedrock for grading |
| chatTutor Lambda | Loads all resource summaries, maintains conversation via Converse API |
| progressTracker Lambda | Reads/writes completion and score data in DDB |
| DynamoDB | Single-table store for all entities |
| S3 | Stores scraped/summarized resource content for quiz gen and tutoring |
| Bedrock (Nova Pro) | All generative AI: search enrichment, course structuring, quiz gen, scoring, tutoring |

## Components and Interfaces

### API Endpoints

All endpoints accept `x-session-id` header (UUID string).

#### 1. Search Resources

```
POST /search
```

**Request:**
```json
{
  "topic": "string (1-200 chars)"
}
```

**Response (200):**
```json
{
  "searchId": "uuid",
  "topic": "string",
  "resources": [
    {
      "resourceId": "uuid",
      "title": "string",
      "url": "string",
      "contentType": "video | article | textbook | repository | documentation | tutorial",
      "estimatedMinutes": "number",
      "description": "string",
      "source": "string (e.g. YouTube, MIT OCW)"
    }
  ]
}
```

**Error (404):**
```json
{
  "error": "NO_RESOURCES_FOUND",
  "message": "No free resources found. Try refining your topic.",
  "suggestions": ["string"]
}
```

#### 2. Build Course

```
POST /courses
```

**Request:**
```json
{
  "searchId": "uuid",
  "selectedResourceIds": ["uuid", "uuid"]
}
```

**Response (200):**
```json
{
  "courseId": "uuid",
  "title": "string",
  "description": "string",
  "totalEstimatedMinutes": "number",
  "modules": [
    {
      "moduleId": "uuid",
      "title": "string",
      "learningObjective": "string",
      "resources": [
        {
          "resourceId": "uuid",
          "title": "string",
          "url": "string",
          "contentType": "string",
          "estimatedMinutes": "number",
          "order": "number"
        }
      ],
      "order": "number"
    }
  ]
}
```

#### 3. Generate Quiz

```
POST /quizzes
```

**Request:**
```json
{
  "courseId": "uuid",
  "resourceId": "uuid"
}
```

**Response (200):**
```json
{
  "quizId": "uuid",
  "resourceId": "uuid",
  "questions": [
    {
      "questionId": "uuid",
      "type": "multiple_choice | true_false | short_answer",
      "text": "string",
      "options": ["string"] | null,
      "order": "number"
    }
  ]
}
```

#### 4. Submit Quiz

```
POST /quizzes/{quizId}/submit
```

**Request:**
```json
{
  "answers": [
    {
      "questionId": "uuid",
      "answer": "string"
    }
  ]
}
```

**Response (200):**
```json
{
  "quizId": "uuid",
  "score": "number (0-100)",
  "passed": "boolean",
  "results": [
    {
      "questionId": "uuid",
      "correct": "boolean",
      "correctAnswer": "string",
      "explanation": "string"
    }
  ],
  "recommendation": "string | null"
}
```

#### 5. Chat with AI Tutor

```
POST /chat
```

**Request:**
```json
{
  "courseId": "uuid",
  "message": "string"
}
```

**Response (200):**
```json
{
  "reply": "string",
  "citations": [
    {
      "resourceTitle": "string",
      "resourceId": "uuid"
    }
  ]
}
```

#### 6. Get Progress

```
GET /courses/{courseId}/progress
```

**Response (200):**
```json
{
  "courseId": "uuid",
  "completionPercentage": "number (0-100)",
  "modules": [
    {
      "moduleId": "uuid",
      "title": "string",
      "complete": "boolean",
      "completionPercentage": "number",
      "resources": [
        {
          "resourceId": "uuid",
          "title": "string",
          "completed": "boolean",
          "quizScore": "number | null"
        }
      ]
    }
  ]
}
```

#### 7. Mark Resource Complete

```
POST /courses/{courseId}/resources/{resourceId}/complete
```

**Response (200):**
```json
{
  "resourceId": "uuid",
  "completed": true,
  "moduleCompletionPercentage": "number",
  "courseCompletionPercentage": "number"
}
```

### Frontend Components

```mermaid
graph TD
    App["App (Router)"]
    TopicSearch["TopicSearchPage"]
    Catalog["ResourceCatalogPage"]
    CourseView["CourseViewPage"]
    ResourceDetail["ResourceDetailPage"]
    QuizView["QuizPage"]
    ChatPanel["ChatPanel (sidebar)"]
    ProgressBar["ProgressBar"]

    App --> TopicSearch
    App --> Catalog
    App --> CourseView
    CourseView --> ResourceDetail
    CourseView --> ProgressBar
    ResourceDetail --> QuizView
    CourseView --> ChatPanel
```

| Component | Description |
|---|---|
| TopicSearchPage | Text input + submit. Calls `POST /search`. Shows loading spinner (up to 30s). |
| ResourceCatalogPage | Displays resources grouped by content type. Checkboxes for selection. Running total of estimated time. "Build Course" button enabled when ≥ 2 selected. |
| CourseViewPage | Shows modules in order. Each module lists its resources. Progress bar at top. Chat panel on right side. |
| ResourceDetailPage | Embeds or links to the resource. "Mark Complete" button triggers quiz generation. |
| QuizPage | Renders 3-5 questions. Submit button. Shows results with explanations. Shows recommendation if score < 60%. |
| ChatPanel | Persistent sidebar on CourseViewPage. Text input + message history. Shows citations inline. |
| ProgressBar | Visual indicator of course/module completion percentage. |



## Data Models

### DynamoDB Single-Table Design

All entities live in one DynamoDB table: `OpenPathTable`.

**Key schema:**
- `PK` (Partition Key) — String
- `SK` (Sort Key) — String
- GSI1: `GSI1PK` / `GSI1SK` — for reverse lookups

#### Entity Access Patterns

| Access Pattern | PK | SK |
|---|---|---|
| Get session | `SESSION#<sessionId>` | `META` |
| List searches for session | `SESSION#<sessionId>` | `SEARCH#<searchId>` |
| Get search resources | `SEARCH#<searchId>` | `RESOURCE#<resourceId>` |
| Get course | `SESSION#<sessionId>` | `COURSE#<courseId>` |
| Get course modules | `COURSE#<courseId>` | `MODULE#<order>` |
| Get module resources | `MODULE#<moduleId>` | `RESOURCE#<order>` |
| Get quiz | `COURSE#<courseId>` | `QUIZ#<resourceId>` |
| Get quiz attempt | `QUIZ#<quizId>` | `ATTEMPT#<timestamp>` |
| Get progress | `COURSE#<courseId>` | `PROGRESS#<resourceId>` |
| Get chat history | `COURSE#<courseId>` | `CHAT#<timestamp>` |

#### Entity Schemas

**Session**
```json
{
  "PK": "SESSION#<sessionId>",
  "SK": "META",
  "createdAt": "ISO8601",
  "lastActiveAt": "ISO8601",
  "ttl": "number (epoch + 24h)"
}
```

**Search Result (per resource)**
```json
{
  "PK": "SEARCH#<searchId>",
  "SK": "RESOURCE#<resourceId>",
  "GSI1PK": "SESSION#<sessionId>",
  "GSI1SK": "SEARCH#<searchId>",
  "title": "string",
  "url": "string",
  "contentType": "video | article | textbook | repository | documentation | tutorial",
  "estimatedMinutes": "number",
  "description": "string",
  "source": "string",
  "topic": "string",
  "createdAt": "ISO8601",
  "ttl": "number"
}
```

**Course**
```json
{
  "PK": "SESSION#<sessionId>",
  "SK": "COURSE#<courseId>",
  "title": "string",
  "description": "string",
  "totalEstimatedMinutes": "number",
  "totalResources": "number",
  "completedResources": "number",
  "createdAt": "ISO8601",
  "ttl": "number"
}
```

**Module**
```json
{
  "PK": "COURSE#<courseId>",
  "SK": "MODULE#<order (zero-padded)>",
  "moduleId": "uuid",
  "title": "string",
  "learningObjective": "string",
  "resourceCount": "number",
  "completedCount": "number",
  "order": "number",
  "ttl": "number"
}
```

**Module Resource (ordered link)**
```json
{
  "PK": "MODULE#<moduleId>",
  "SK": "RESOURCE#<order (zero-padded)>",
  "resourceId": "uuid",
  "title": "string",
  "url": "string",
  "contentType": "string",
  "estimatedMinutes": "number",
  "order": "number",
  "ttl": "number"
}
```

**Quiz**
```json
{
  "PK": "COURSE#<courseId>",
  "SK": "QUIZ#<resourceId>",
  "quizId": "uuid",
  "questions": [
    {
      "questionId": "uuid",
      "type": "multiple_choice | true_false | short_answer",
      "text": "string",
      "options": ["string"] | null,
      "correctAnswer": "string",
      "explanation": "string",
      "order": "number"
    }
  ],
  "createdAt": "ISO8601",
  "ttl": "number"
}
```

**Quiz Attempt**
```json
{
  "PK": "QUIZ#<quizId>",
  "SK": "ATTEMPT#<timestamp>",
  "GSI1PK": "COURSE#<courseId>",
  "GSI1SK": "QUIZATTEMPT#<resourceId>#<timestamp>",
  "score": "number (0-100)",
  "passed": "boolean",
  "answers": [
    {
      "questionId": "uuid",
      "studentAnswer": "string",
      "correct": "boolean"
    }
  ],
  "createdAt": "ISO8601",
  "ttl": "number"
}
```

**Progress (per resource)**
```json
{
  "PK": "COURSE#<courseId>",
  "SK": "PROGRESS#<resourceId>",
  "moduleId": "uuid",
  "completed": "boolean",
  "completedAt": "ISO8601 | null",
  "latestQuizScore": "number | null",
  "ttl": "number"
}
```

**Chat Message**
```json
{
  "PK": "COURSE#<courseId>",
  "SK": "CHAT#<timestamp>#<role>",
  "role": "user | assistant",
  "content": "string",
  "citations": [{ "resourceTitle": "string", "resourceId": "uuid" }] | null,
  "ttl": "number"
}
```

### S3 Object Layout

Resource summaries are stored in S3 for quiz generation and AI tutoring context.

```
s3://openpath-resources-<account>/
  └── <sessionId>/
      └── <courseId>/
          └── <resourceId>.json
```

Each file contains:
```json
{
  "resourceId": "uuid",
  "title": "string",
  "url": "string",
  "contentType": "string",
  "summary": "string (Bedrock-generated summary of the resource content, ~500-1000 words)",
  "keyTopics": ["string"],
  "scrapedAt": "ISO8601"
}
```

Resource content is scraped/summarized during course generation (`buildCourse` Lambda) and stored in S3. The `chatTutor` and `generateQuiz` Lambdas read these summaries.

### TTL Strategy

All DynamoDB items and S3 objects use a 24-hour TTL from creation. This keeps storage costs near zero for a hackathon and avoids orphaned data since there are no user accounts.



## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Free resource filter

*For any* set of resource objects with mixed accessibility statuses (free, paid, freemium), the resource filter function SHALL return only resources marked as freely accessible, and the output set SHALL be a subset of the input set.

**Validates: Requirements 1.3**

### Property 2: Resource data completeness

*For any* raw search result from the web search API, the resource mapper function SHALL produce an object containing all required fields (title, url, contentType, estimatedMinutes, description, source) with non-empty values, or reject the result entirely.

**Validates: Requirements 1.4**

### Property 3: Resource grouping by content type

*For any* list of resources with varying content types, the grouping function SHALL partition them such that every resource in a group has the same content type, every resource from the input appears in exactly one group, and no resources are lost or duplicated.

**Validates: Requirements 2.1**

### Property 4: Total estimated time calculation

*For any* list of resources with positive estimatedMinutes values and any selection state, the computed total estimated time SHALL equal the arithmetic sum of estimatedMinutes for all selected resources.

**Validates: Requirements 2.3, 3.5**

### Property 5: Build course selection validation

*For any* selection state with N selected resources, the "Build Course" action SHALL be enabled if and only if N ≥ 2.

**Validates: Requirements 2.4, 2.5**

### Property 6: Course structure validity

*For any* course output from the course builder, the course SHALL have a non-empty title, a non-empty description, and at least one module, and every module SHALL have a non-empty title, a non-empty learning objective, and at least one resource.

**Validates: Requirements 3.1, 3.3**

### Property 7: Resource-module assignment integrity

*For any* course built from a set of selected resources, every selected resource SHALL appear in exactly one module (no duplicates, no omissions), and the union of all module resource sets SHALL equal the original selected resource set.

**Validates: Requirements 3.2**

### Property 8: Quiz question count invariant

*For any* generated quiz, the number of questions SHALL be between 3 and 5 inclusive.

**Validates: Requirements 4.1**

### Property 9: Deterministic quiz scoring

*For any* quiz with multiple-choice or true/false questions and any set of student answers, the score SHALL equal (number of correct answers / total questions) × 100, where a correct answer is an exact match with the stored correct answer.

**Validates: Requirements 4.3**

### Property 10: Quiz recommendation threshold

*For any* quiz score between 0 and 100, a review recommendation SHALL be present if and only if the score is strictly less than 60.

**Validates: Requirements 4.5**

### Property 11: Conversation history ordering

*For any* sequence of chat messages in a session, the conversation builder SHALL include all prior messages in chronological order, and the resulting message array length SHALL equal the number of prior messages plus the new user message.

**Validates: Requirements 5.3**

### Property 12: Progress calculation and module completion

*For any* course with modules and resources in any completion state, the module completion percentage SHALL equal (completed resources in module / total resources in module) × 100, the course completion percentage SHALL equal (total completed resources / total resources) × 100, and a module SHALL be marked complete if and only if all its resources are completed.

**Validates: Requirements 6.1, 6.2, 6.4**

## Error Handling

### API Error Responses

All API endpoints return errors in a consistent format:

```json
{
  "error": "ERROR_CODE",
  "message": "Human-readable description"
}
```

| Scenario | HTTP Status | Error Code | Handling |
|---|---|---|---|
| Invalid/missing session ID | 400 | `INVALID_SESSION` | Frontend generates a new sessionId and retries |
| Topic input empty or > 200 chars | 400 | `INVALID_TOPIC` | Frontend validates before sending |
| No resources found for topic | 404 | `NO_RESOURCES_FOUND` | Show message + topic refinement suggestions |
| Fewer than 2 resources selected | 400 | `INSUFFICIENT_SELECTION` | Frontend prevents submission; backend validates |
| Search ID not found | 404 | `SEARCH_NOT_FOUND` | Redirect to topic search page |
| Course ID not found | 404 | `COURSE_NOT_FOUND` | Redirect to topic search page |
| Resource not in course | 404 | `RESOURCE_NOT_FOUND` | Show error, stay on course view |
| Quiz not found | 404 | `QUIZ_NOT_FOUND` | Regenerate quiz |
| Bedrock timeout (>30s search, >20s course, >10s chat, >5s quiz) | 504 | `AI_TIMEOUT` | Show retry button with message |
| Bedrock throttling | 429 | `AI_THROTTLED` | Exponential backoff with 3 retries, then show "try again later" |
| Web search API failure | 502 | `SEARCH_API_ERROR` | Show error + suggest trying a different topic |
| DynamoDB write failure | 500 | `STORAGE_ERROR` | Retry once, then show error |
| S3 read/write failure | 500 | `STORAGE_ERROR` | Retry once, then show error |
| Malformed Bedrock response (unparseable JSON) | 500 | `AI_PARSE_ERROR` | Retry once with adjusted prompt, then show error |

### Frontend Error Handling

- All API calls wrapped in try/catch with loading states
- Network errors show a toast notification with retry option
- Session expiry (24h TTL) detected by 404 on course endpoints → prompt to start a new session
- localStorage quota exceeded → clear oldest session data, warn user

### Lambda Error Handling

- All Lambdas use structured logging (JSON) to CloudWatch
- Bedrock calls wrapped with timeout + retry (max 2 retries, exponential backoff)
- DynamoDB calls use conditional writes where appropriate to prevent race conditions
- Input validation at the Lambda handler level before any external calls

## Testing Strategy

### Unit Tests

Unit tests cover pure functions and data transformations using example-based testing:

- **Resource mapper**: Verify specific raw search results map to correct resource objects
- **Resource filter**: Verify specific paid/free resources are correctly filtered
- **Grouping function**: Verify specific resource lists group correctly by content type
- **Course parser**: Verify specific Bedrock responses parse into valid course structures
- **Quiz parser**: Verify specific Bedrock responses parse into valid quiz objects
- **Score calculator**: Verify specific answer sets produce correct scores
- **Progress calculator**: Verify specific completion states produce correct percentages
- **Conversation builder**: Verify specific message histories build correct Converse API payloads
- **Validation functions**: Verify topic input validation, selection count validation, session ID format

### Property-Based Tests

Property-based tests use [fast-check](https://github.com/dubzzz/fast-check) (JavaScript/TypeScript) to verify universal properties across generated inputs. Each property test runs a minimum of 100 iterations.

| Property | Test Description | Tag |
|---|---|---|
| Property 1 | Generate resources with random free/paid status, verify filter output | Feature: course-forge, Property 1: Free resource filter |
| Property 2 | Generate raw search results with random fields, verify mapper completeness | Feature: course-forge, Property 2: Resource data completeness |
| Property 3 | Generate resource lists with random content types, verify grouping | Feature: course-forge, Property 3: Resource grouping by content type |
| Property 4 | Generate resource lists with random times and selections, verify sum | Feature: course-forge, Property 4: Total estimated time calculation |
| Property 5 | Generate random selection counts (0-50), verify build enabled iff ≥ 2 | Feature: course-forge, Property 5: Build course selection validation |
| Property 6 | Generate random course structures, verify required fields at all levels | Feature: course-forge, Property 6: Course structure validity |
| Property 7 | Generate random resource sets and module assignments, verify bijection | Feature: course-forge, Property 7: Resource-module assignment integrity |
| Property 8 | Generate random quiz payloads, verify question count 3-5 | Feature: course-forge, Property 8: Quiz question count invariant |
| Property 9 | Generate random quizzes and answers, verify score calculation | Feature: course-forge, Property 9: Deterministic quiz scoring |
| Property 10 | Generate random scores 0-100, verify recommendation threshold | Feature: course-forge, Property 10: Quiz recommendation threshold |
| Property 11 | Generate random message sequences, verify ordering and completeness | Feature: course-forge, Property 11: Conversation history ordering |
| Property 12 | Generate random course/module completion states, verify percentages and flags | Feature: course-forge, Property 12: Progress calculation and module completion |

### Integration Tests

Integration tests verify end-to-end flows with real AWS services (or LocalStack for local dev):

- **Search flow**: Submit topic → verify DynamoDB contains search results
- **Course build flow**: Select resources → build course → verify DynamoDB course + S3 summaries
- **Quiz flow**: Mark resource complete → generate quiz → submit answers → verify scoring and storage
- **Chat flow**: Send message → verify response includes citations → send follow-up → verify context maintained
- **Progress flow**: Complete resources → verify progress percentages update correctly
- **Session TTL**: Create session → wait → verify items are cleaned up

### Test Infrastructure

- **Runtime**: Node.js 20 with TypeScript
- **Test runner**: Vitest
- **Property testing**: fast-check
- **Mocking**: Vitest mocks for AWS SDK calls in unit tests
- **Local AWS**: LocalStack for integration tests (DynamoDB, S3)
- **CI**: Run unit + property tests on every commit; integration tests on PR merge
