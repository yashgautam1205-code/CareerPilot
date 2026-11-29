import { PrismaClient, SkillImportance } from '@prisma/client';

const prisma = new PrismaClient();

const skills = [
  { slug: 'python', name: 'Python', category: 'Programming', description: 'Python programming fundamentals.' },
  { slug: 'javascript', name: 'JavaScript', category: 'Programming', description: 'Core JavaScript for browser and server applications.' },
  { slug: 'html', name: 'HTML', category: 'Web development', description: 'Semantic structure for web pages.' },
  { slug: 'css', name: 'CSS', category: 'Web development', description: 'Responsive styling and layout for the web.' },
  { slug: 'react', name: 'React', category: 'Web development', description: 'Component-based frontend application development.' },
  { slug: 'backend-development', name: 'Backend development', category: 'Web development', description: 'Server-side application and service development.' },
  { slug: 'rest-apis', name: 'REST APIs', category: 'Web development', description: 'Design and use HTTP APIs.' },
  { slug: 'databases', name: 'Databases', category: 'Data', description: 'Model and work with persistent data stores.' },
  { slug: 'git', name: 'Git', category: 'Developer tools', description: 'Version control and collaborative workflows.' },
  { slug: 'basic-mathematics', name: 'Basic Mathematics', category: 'Mathematics', description: 'Foundational algebra and quantitative reasoning.' },
  { slug: 'linear-algebra', name: 'Linear Algebra', category: 'Mathematics', description: 'Vectors, matrices and linear transformations.' },
  { slug: 'machine-learning-fundamentals', name: 'Machine Learning Fundamentals', category: 'AI', description: 'Foundational supervised and unsupervised machine learning.' },
  { slug: 'sql', name: 'SQL', category: 'Data', description: 'Relational data querying with SQL.' },
  { slug: 'statistics', name: 'Statistics', category: 'Mathematics', description: 'Probability and statistical reasoning.' },
  { slug: 'data-analysis', name: 'Data analysis', category: 'Data', description: 'Exploring and interpreting datasets.' },
  { slug: 'machine-learning', name: 'Machine learning', category: 'AI', description: 'Core supervised and unsupervised learning concepts.' },
  { slug: 'typescript', name: 'TypeScript', category: 'Programming', description: 'Typed JavaScript application development.' },
];

const careerPaths = [
  {
    slug: 'ai-ml-engineer',
    name: 'AI / ML Engineer',
    description: 'Build and integrate machine-learning systems and applications.',
    requirements: [
      ['python', 3, SkillImportance.CORE],
      ['basic-mathematics', 2, SkillImportance.IMPORTANT],
      ['statistics', 2, SkillImportance.IMPORTANT],
      ['linear-algebra', 2, SkillImportance.IMPORTANT],
      ['machine-learning', 3, SkillImportance.CORE],
      ['machine-learning-fundamentals', 2, SkillImportance.CORE],
      ['sql', 2, SkillImportance.IMPORTANT],
    ],
  },
  {
    slug: 'data-scientist',
    name: 'Data Scientist',
    description: 'Use data analysis and statistical methods to answer practical questions.',
    requirements: [
      ['python', 3, SkillImportance.CORE],
      ['statistics', 3, SkillImportance.CORE],
      ['data-analysis', 3, SkillImportance.CORE],
      ['sql', 2, SkillImportance.IMPORTANT],
    ],
  },
  {
    slug: 'full-stack-developer',
    name: 'Full Stack Developer',
    description: 'Develop web applications across frontend and backend layers.',
    requirements: [
      ['typescript', 3, SkillImportance.CORE],
      ['html', 2, SkillImportance.CORE],
      ['css', 2, SkillImportance.CORE],
      ['javascript', 3, SkillImportance.CORE],
      ['react', 3, SkillImportance.CORE],
      ['backend-development', 2, SkillImportance.CORE],
      ['rest-apis', 2, SkillImportance.IMPORTANT],
      ['databases', 2, SkillImportance.IMPORTANT],
      ['git', 2, SkillImportance.IMPORTANT],
      ['sql', 2, SkillImportance.IMPORTANT],
    ],
  },
] as const;

async function seedCatalog(): Promise<void> {
  for (const skill of skills) {
    await prisma.skill.upsert({
      where: { slug: skill.slug },
      update: { name: skill.name, category: skill.category, description: skill.description },
      create: skill,
    });
  }

  for (const career of careerPaths) {
    const careerPath = await prisma.careerPath.upsert({
      where: { slug: career.slug },
      update: { name: career.name, description: career.description, isActive: true },
      create: { slug: career.slug, name: career.name, description: career.description },
    });

    for (const [skillSlug, requiredLevel, importance] of career.requirements) {
      const skill = await prisma.skill.findUniqueOrThrow({ where: { slug: skillSlug } });
      await prisma.careerSkillRequirement.upsert({
        where: {
          careerPathId_skillId: {
            careerPathId: careerPath.id,
            skillId: skill.id,
          },
        },
        update: { requiredLevel, importance },
        create: {
          careerPathId: careerPath.id,
          skillId: skill.id,
          requiredLevel,
          importance,
        },
      });
    }
  }
}

seedCatalog()
  .catch((error: unknown) => {
    console.error('CareerPilot catalog seed failed.');
    process.exitCode = 1;
    throw error;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
