export type PortfolioAssessmentInput = {
  name: string; title: string; bio: string | null; profileImage: string | null;
  education: number; experience: number; skills: number; projects: number;
};

export function assessPortfolio(input: PortfolioAssessmentInput) {
  const checks = [
    { id: "identity", label: "Professional identity", complete: Boolean(input.name.trim() && input.title.trim()), advice: "Add your name and professional title." },
    { id: "biography", label: "Biography", complete: Boolean(input.bio?.trim()), advice: "Introduce your experience and professional focus in your biography." },
    { id: "photo", label: "Profile image", complete: Boolean(input.profileImage), advice: "Consider adding a professional profile image if appropriate." },
    { id: "education", label: "Education", complete: input.education > 0, advice: "Add relevant qualifications in Education." },
    { id: "experience", label: "Experience", complete: input.experience > 0, advice: "Add relevant work experience." },
    { id: "skills", label: "Skills", complete: input.skills > 0, advice: "List skills relevant to your audience." },
    { id: "projects", label: "Projects", complete: input.projects > 0, advice: "Add selected work or projects where appropriate." },
  ];
  return { checks, completed: checks.filter(check => check.complete).length, total: checks.length };
}

export type PortfolioEvidence = {
  bio: string | null;
  projects: { title: string; description: string | null; technologies: string | null }[];
  experiences: { jobTitle: string; description: string | null }[];
  skills: { name: string }[];
  education: { institution: string; field: string | null }[];
  certifications: number;
  verifiedCertifications: number;
};

export function recommendPortfolio(input: PortfolioEvidence) {
  const suggestions: { id: string; priority: "high" | "medium" | "optional"; section: string; advice: string; reason: string }[] = [];
  const add = (id: string, priority: "high" | "medium" | "optional", section: string, advice: string, reason: string) =>
    suggestions.push({ id, priority, section, advice, reason });
  if (input.bio && input.bio.trim().length < 100) add("bio-depth", "medium", "Profile", "Add your professional focus and the audience you serve.", "Your biography is brief.");
  for (const project of input.projects.slice(0, 10)) {
    if (!project.description || project.description.trim().length < 80) add("project-" + project.title, "high", "Projects", "Describe the problem, your contribution and the outcome for " + project.title + ".", "The saved project description has limited detail.");
  }
  for (const experience of input.experiences.slice(0, 10)) {
    if (!experience.description?.trim()) add("experience-" + experience.jobTitle, "high", "Experience", "Add responsibilities and results for " + experience.jobTitle + ".", "This role has no description.");
  }
  if (input.skills.length && input.projects.length && input.projects.every(project => !project.technologies?.trim())) {
    add("skill-evidence", "medium", "Projects", "Add relevant technologies to projects where applicable.", "Your projects currently have no technologies listed.");
  }
  if (input.certifications > input.verifiedCertifications) add("credential", "optional", "Additional professional content", "Request independent review for credentials with a public issuer link.", "Some saved certifications have no verified review.");
  if (input.education.some(item => !item.field?.trim())) add("education-field", "optional", "Education", "Add a field of study where relevant.", "Some qualifications have no field of study.");
  return suggestions.slice(0, 20);
}
