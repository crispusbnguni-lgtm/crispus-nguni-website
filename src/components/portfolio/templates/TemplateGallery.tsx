"use client";

import { useState } from "react";
import type { PortfolioData } from "./ProfessionalTemplate";
import { ProductPortfolioDocument } from "./ProductPortfolioDocument";
import { PORTFOLIO_TEMPLATES } from "@/lib/product/portfolio-templates";
import styles from "./TemplateGallery.module.css";

type PreviewIdentity = Pick<PortfolioData,
  "slug" | "published" | "name" | "title" | "bio" | "profileImage" | "location" |
  "phone" | "website" | "linkedin" | "instagram" | "facebook" | "youtube" | "tiktok" | "whatsapp" |
  "showHero" | "showAbout" | "showServices" | "showExperience" | "showEducation" | "showSkills" |
  "showProjects" | "showTestimonials" | "showInsights" | "showContact">;

type Props = { portfolio: PreviewIdentity; currentTemplate: string; adminUserId?: string };
type CollectionKey = "services" | "experiences" | "education" | "skills" | "projects" | "testimonials" | "insights";
type ContentPayload = Pick<PortfolioData, CollectionKey>;

const collectionRoutes: { key: CollectionKey; path: string }[] = [
  { key: "services", path: "/api/services" },
  { key: "experiences", path: "/api/experience" },
  { key: "education", path: "/api/education" },
  { key: "skills", path: "/api/skills" },
  { key: "projects", path: "/api/projects" },
  { key: "testimonials", path: "/api/testimonials" },
  { key: "insights", path: "/api/insights" },
];

async function loadPreviewContent(adminUserId: string): Promise<ContentPayload> {
  const entries = await Promise.all(collectionRoutes.map(async ({ key, path }) => {
    const url = new URL(path, window.location.origin);
    if (adminUserId) url.searchParams.set("adminUserId", adminUserId);
    const response = await fetch(url, { method: "GET", cache: "no-store", credentials: "same-origin" });
    const data = await response.json() as Record<string, unknown>;
    const routeKey = key === "experiences" ? "experiences" : key;
    if (!response.ok || data.success !== true || !Array.isArray(data[routeKey])) {
      throw new Error(typeof data.message === "string" ? data.message : `Unable to load ${key} for the preview.`);
    }
    return [key, data[routeKey]] as const;
  }));
  const result = Object.fromEntries(entries) as unknown as ContentPayload;
  return {
    ...result,
    experiences: result.experiences.map((item) => ({ ...item, startDate: new Date(String(item.startDate)), endDate: item.endDate ? new Date(String(item.endDate)) : null })),
    education: result.education.map((item) => ({ ...item, startDate: new Date(String(item.startDate)), endDate: item.endDate ? new Date(String(item.endDate)) : null })),
    insights: result.insights.map((item) => ({ ...item, publishedAt: item.publishedAt ? new Date(String(item.publishedAt)) : null })),
  };
}

export function TemplateGallery({ portfolio, currentTemplate, adminUserId = "" }: Props) {
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [content, setContent] = useState<ContentPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const preview = PORTFOLIO_TEMPLATES.find((template) => template.id === previewId);

  async function openPreview(templateId: string) {
    if (previewId === templateId) {
      setPreviewId(null);
      return;
    }
    setPreviewId(templateId);
    setError("");
    if (content) return;
    setLoading(true);
    try {
      setContent(await loadPreviewContent(adminUserId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load portfolio content for preview.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section aria-labelledby="template-gallery-title" className={styles.gallery}>
      <div className={styles.heading}>
        <div>
          <p className={styles.eyebrow}>Preview gallery</p>
          <h3 id="template-gallery-title" className={styles.title}>Explore 14 portfolio layouts</h3>
          <p className={styles.description}>Preview uses the same portfolio document and content components as the public page. It never saves or publishes a template.</p>
        </div>
        <span className={styles.status}>14 registered compositions · Published edits remain protected</span>
      </div>

      <div className={styles.grid}>
        {PORTFOLIO_TEMPLATES.map((template) => (
          <article key={template.id} className={`${styles.card} ${previewId === template.id ? styles.selected : ""}`}>
            <div aria-hidden="true" className={`${styles.thumbnail} ${styles[template.layout]}`}>
              <span className={styles.thumbHeader} />
              <span className={styles.thumbPortrait} />
              <span className={styles.thumbCopy} />
              <span className={styles.thumbAccent} />
              <span className={styles.thumbNav} />
            </div>
            <div className={styles.cardCopy}>
              <div className={styles.cardTitleRow}><h4>{template.name}</h4><span>{template.category}</span></div>
              <p>{template.sections.length} organized content destinations</p>
              <button type="button" className={styles.previewButton} aria-pressed={previewId === template.id} onClick={() => void openPreview(template.id)}>
                {previewId === template.id ? "Close preview" : "Preview layout"}
              </button>
              {currentTemplate === template.id && <span className={styles.current}>Current saved template</span>}
            </div>
          </article>
        ))}
      </div>

      {preview && (
        <div className={styles.previewPanel} aria-live="polite">
          <div className={styles.previewMeta}><span>Layout preview</span><strong>{preview.name}</strong></div>
          {loading && <p role="status">Loading saved portfolio content…</p>}
          {error && <p role="alert">{error}</p>}
          {content && !error && <ProductPortfolioDocument templateId={preview.id} portfolio={{ ...portfolio, ...content }} previewMode />}
          <p className={styles.previewNote}>This preview reflects the current editor content and does not save a template or publish changes.</p>
        </div>
      )}
    </section>
  );
}
