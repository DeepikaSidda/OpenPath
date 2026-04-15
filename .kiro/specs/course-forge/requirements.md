# Requirements Document

## Introduction

OpenPath is an AI-powered platform that builds structured courses from free internet resources chosen by the user. A student types a topic, the system searches the internet for all available free resources, presents them as a browsable catalog, and the student picks which resources to include. The system then assembles those selections into a sequenced course with a quiz after every single resource and an AI chat assistant that has ingested all chosen content to answer questions like a live tutor. Built on AWS (Bedrock, DynamoDB, Lambda, Amplify, S3) for a 24-hour hackathon. No authentication, no user profiles — session-based only. Core flow: Search → Present → User Picks → Build Course → Quiz per Resource → AI Tutor.

## Glossary

- **Resource_Finder**: The subsystem that searches the open internet for free educational resources matching a given topic
- **Resource_Catalog**: The presented list of all discovered free resources for a topic, from which the Student selects
- **Course_Builder**: The subsystem that structures user-selected resources into a sequenced course
- **Course**: A structured learning path composed of ordered Modules, built from resources the Student selected
- **Module**: A thematic grouping of related Resources within a Course, used for organizational structure
- **Resource**: A single piece of free educational content (YouTube video, blog post, textbook chapter, GitHub repo, documentation page, tutorial) selected by the Student
- **Quiz_Engine**: The AI subsystem that generates a quiz for each individual Resource based on its content
- **Quiz**: A set of AI-generated questions associated with a single Resource, used to assess comprehension of that resource
- **AI_Tutor**: The conversational AI assistant that has read all chosen Resource content and answers questions like a live human tutor
- **Progress_Tracker**: The subsystem that records which Resources are completed and Quiz scores
- **Topic_Input**: A free-text description provided by a Student describing what they want to learn
- **Session_Store**: The browser-based session storage that persists course data, progress, and quiz results without authentication

## Requirements

### Requirement 1: Topic Search and Resource Discovery

**User Story:** As a student, I want to type what I want to learn and have the system find all available free resources on that topic, so that I can see everything that is out there before building my course.

#### Acceptance Criteria

1. WHEN a Student submits a Topic_Input, THE Resource_Finder SHALL search the open internet for free educational resources matching the topic and return results within 30 seconds.
2. THE Resource_Finder SHALL search across YouTube, MIT OpenCourseWare, free textbook repositories, blog tutorials, GitHub repositories, official documentation sites, and open educational platforms.
3. THE Resource_Finder SHALL include only resources that are freely accessible without a paid subscription or paywall.
4. THE Resource_Finder SHALL return for each discovered resource a title, source URL, content type (video, article, textbook, repository, documentation, tutorial), estimated consumption time, and a brief description.
5. IF the Resource_Finder cannot find any free resources for a Topic_Input, THEN THE Resource_Finder SHALL notify the Student that no free resources were found and suggest refining the topic.

### Requirement 2: Resource Presentation and Selection

**User Story:** As a student, I want to see all found resources presented as a browsable catalog and choose which ones to include in my course, so that I have full control over what I learn from.

#### Acceptance Criteria

1. WHEN the Resource_Finder completes a search, THE Resource_Catalog SHALL display all discovered resources grouped by content type with title, source, estimated time, and description for each.
2. THE Resource_Catalog SHALL allow the Student to select or deselect individual resources for inclusion in the course.
3. THE Resource_Catalog SHALL display the total estimated time for all currently selected resources.
4. WHEN the Student has selected at least 2 resources, THE Resource_Catalog SHALL enable a "Build Course" action to proceed to course generation.
5. IF the Student has not selected any resources and attempts to build a course, THEN THE Resource_Catalog SHALL prompt the Student to select at least 2 resources before proceeding.

### Requirement 3: Course Generation from User Selections

**User Story:** As a student, I want the system to take my selected resources and organize them into a structured course with logical modules, so that I have a clear learning path.

#### Acceptance Criteria

1. WHEN a Student confirms selected resources and triggers course generation, THE Course_Builder SHALL generate a Course with a title, description, and ordered list of Modules within 20 seconds.
2. THE Course_Builder SHALL group the selected Resources into Modules based on subtopic similarity and sequence Modules from foundational concepts to advanced topics.
3. THE Course_Builder SHALL assign each Module a title, a learning objective, and an ordered list of the Student's selected Resources.
4. THE Course_Builder SHALL sequence Resources within each Module in a logical learning order.
5. THE Course_Builder SHALL calculate and display the total estimated completion time for the Course based on the sum of individual Resource consumption times.

### Requirement 4: Per-Resource Quizzes

**User Story:** As a student, I want a quiz after every single resource I complete, so that I can immediately test my understanding of that specific material.

#### Acceptance Criteria

1. WHEN a Student marks a Resource as completed, THE Quiz_Engine SHALL generate a Quiz containing between 3 and 5 questions based on that specific Resource's content.
2. THE Quiz_Engine SHALL generate questions of mixed types: multiple choice, true/false, and short answer.
3. WHEN a Student submits Quiz answers, THE Quiz_Engine SHALL score the submission and return results with correct answers and explanations within 5 seconds.
4. THE Quiz_Engine SHALL store each Quiz attempt in the Session_Store including the Resource identifier, score, and timestamp.
5. IF a Student scores below 60% on a Resource Quiz, THEN THE Quiz_Engine SHALL recommend the Student review that Resource before moving to the next one.

### Requirement 5: AI Chat Assistant

**User Story:** As a student, I want an AI chat assistant that has read all the content I chose for my course, so that it can answer my questions like a live human tutor who has studied all the material.

#### Acceptance Criteria

1. WHEN a Course is generated, THE AI_Tutor SHALL ingest the content of all Resources selected by the Student so that responses are grounded in the chosen material.
2. WHEN a Student sends a question to the AI_Tutor, THE AI_Tutor SHALL respond with an answer derived from the ingested Resource content within 10 seconds.
3. THE AI_Tutor SHALL maintain conversation history within a session so that follow-up questions reference prior context.
4. WHEN answering a question, THE AI_Tutor SHALL cite the specific Resource (by title) from which the answer is derived.
5. IF the AI_Tutor cannot answer a question from the ingested Resource content, THEN THE AI_Tutor SHALL state that the question falls outside the chosen course material and suggest relevant search terms.

### Requirement 6: Progress Tracking

**User Story:** As a student, I want to see which resources I have completed and my quiz scores, so that I know where I stand in my course.

#### Acceptance Criteria

1. WHEN a Student marks a Resource as completed, THE Progress_Tracker SHALL update the Module completion percentage and the overall Course completion percentage.
2. THE Progress_Tracker SHALL display a summary showing completed Resources, remaining Resources, Quiz scores per Resource, and overall Course completion percentage.
3. THE Progress_Tracker SHALL persist all progress data and Quiz results in the Session_Store so that the Student can resume from the same point within the same browser session.
4. WHEN a Student completes all Resources and Quizzes in a Module, THE Progress_Tracker SHALL mark that Module as complete.
