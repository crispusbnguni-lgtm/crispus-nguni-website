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
