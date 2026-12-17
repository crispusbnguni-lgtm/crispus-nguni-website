import type { PortfolioData } from "./ProfessionalTemplate";
import { ProductPortfolioDocument } from "./ProductPortfolioDocument";
import { PORTFOLIO_TEMPLATES } from "@/lib/product/portfolio-templates";

export type ProductPortfolioRendererProps = {
  templateId: string | null | undefined;
  portfolio: PortfolioData;
  publicOrigin?: string | null;
  previewMode?: boolean;
};

export const PRODUCT_TEMPLATE_RENDERERS = PORTFOLIO_TEMPLATES.map(({ id }) => id);

/** Public server boundary for the shared public and editor-preview document. */
export function ProductPortfolioRenderer({
  templateId,
  portfolio,
  publicOrigin = null,
  previewMode = false,
}: ProductPortfolioRendererProps) {
  return (
    <ProductPortfolioDocument
      templateId={templateId}
      portfolio={portfolio}
      publicOrigin={publicOrigin}
      previewMode={previewMode}
    />
  );
}
