INSERT INTO "Skill" ("id", "slug", "name", "category", "description", "createdAt")
VALUES
  (gen_random_uuid(), 'python', 'Python', 'Programming', 'Python programming fundamentals.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'javascript', 'JavaScript', 'Programming', 'Core JavaScript for browser and server applications.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'html', 'HTML', 'Web development', 'Semantic structure for web pages.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'css', 'CSS', 'Web development', 'Responsive styling and layout for the web.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'react', 'React', 'Web development', 'Component-based frontend application development.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'backend-development', 'Backend development', 'Web development', 'Server-side application and service development.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'rest-apis', 'REST APIs', 'Web development', 'Design and use HTTP APIs.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'databases', 'Databases', 'Data', 'Model and work with persistent data stores.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'git', 'Git', 'Developer tools', 'Version control and collaborative workflows.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'basic-mathematics', 'Basic Mathematics', 'Mathematics', 'Foundational algebra and quantitative reasoning.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'linear-algebra', 'Linear Algebra', 'Mathematics', 'Vectors, matrices and linear transformations.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'machine-learning-fundamentals', 'Machine Learning Fundamentals', 'AI', 'Foundational supervised and unsupervised machine learning.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'sql', 'SQL', 'Data', 'Relational data querying with SQL.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'statistics', 'Statistics', 'Mathematics', 'Probability and statistical reasoning.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'data-analysis', 'Data analysis', 'Data', 'Exploring and interpreting datasets.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'machine-learning', 'Machine learning', 'AI', 'Core supervised and unsupervised learning concepts.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'typescript', 'TypeScript', 'Programming', 'Typed JavaScript application development.', CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "category" = EXCLUDED."category",
  "description" = EXCLUDED."description";

INSERT INTO "CareerPath" ("id", "slug", "name", "description", "isActive", "createdAt")
VALUES
  (gen_random_uuid(), 'ai-ml-engineer', 'AI / ML Engineer', 'Build and integrate machine-learning systems and applications.', true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'data-scientist', 'Data Scientist', 'Use data analysis and statistical methods to answer practical questions.', true, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'full-stack-developer', 'Full Stack Developer', 'Develop web applications across frontend and backend layers.', true, CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "isActive" = true;

WITH requested("careerSlug", "skillSlug", "requiredLevel", "importance") AS (
  VALUES
    ('ai-ml-engineer', 'python', 3, 'CORE'),
    ('ai-ml-engineer', 'basic-mathematics', 2, 'IMPORTANT'),
    ('ai-ml-engineer', 'statistics', 2, 'IMPORTANT'),
    ('ai-ml-engineer', 'linear-algebra', 2, 'IMPORTANT'),
    ('ai-ml-engineer', 'machine-learning', 3, 'CORE'),
    ('ai-ml-engineer', 'machine-learning-fundamentals', 3, 'CORE'),
    ('ai-ml-engineer', 'sql', 2, 'IMPORTANT'),
    ('data-scientist', 'python', 3, 'CORE'),
    ('data-scientist', 'basic-mathematics', 2, 'IMPORTANT'),
    ('data-scientist', 'statistics', 3, 'CORE'),
    ('data-scientist', 'data-analysis', 3, 'CORE'),
    ('data-scientist', 'sql', 2, 'IMPORTANT'),
    ('full-stack-developer', 'typescript', 3, 'CORE'),
    ('full-stack-developer', 'html', 2, 'CORE'),
    ('full-stack-developer', 'css', 2, 'CORE'),
    ('full-stack-developer', 'javascript', 3, 'CORE'),
    ('full-stack-developer', 'react', 3, 'CORE'),
    ('full-stack-developer', 'backend-development', 2, 'CORE'),
    ('full-stack-developer', 'rest-apis', 2, 'IMPORTANT'),
    ('full-stack-developer', 'databases', 2, 'IMPORTANT'),
    ('full-stack-developer', 'git', 2, 'IMPORTANT'),
    ('full-stack-developer', 'sql', 2, 'IMPORTANT')
)
INSERT INTO "CareerSkillRequirement" ("id", "careerPathId", "skillId", "requiredLevel", "importance")
SELECT gen_random_uuid(), career."id", skill."id", requested."requiredLevel", requested."importance"::"SkillImportance"
FROM requested
JOIN "CareerPath" career ON career."slug" = requested."careerSlug"
JOIN "Skill" skill ON skill."slug" = requested."skillSlug"
ON CONFLICT ("careerPathId", "skillId") DO UPDATE SET
  "requiredLevel" = EXCLUDED."requiredLevel",
  "importance" = EXCLUDED."importance";
