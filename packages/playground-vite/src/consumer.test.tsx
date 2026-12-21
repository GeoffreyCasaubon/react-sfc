import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import Hello from "./Hello.rsfc";
import Scoped from "./Scoped.rsfc";

it("imports and renders a typed .rsfc component with CSS Modules through Vitest", () => {
  const markup = renderToStaticMarkup(<Hello />);
  expect(markup).toContain("React 19 + Vite");
  expect(markup).toMatch(/<button class="[^"]+">0<\/button>/);
});

it("applies the core scope attribute to rendered elements", () => {
  const markup = renderToStaticMarkup(<Scoped />);
  expect(markup).toMatch(/<div[^>]* data-v-[a-f0-9]{8}="">Scoped text<\/div>/);
});
