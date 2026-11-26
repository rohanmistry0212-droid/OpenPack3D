import { Link } from "react-router";
import { Logo } from "../editor/EditorPage";

export function AboutPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <Link to="/" className="mb-8 flex items-center gap-2 font-semibold">
        <Logo /> OpenPack3D
      </Link>
      <h1 className="mb-4 text-2xl font-bold">About OpenPack3D</h1>
      <div className="space-y-4 text-sm leading-relaxed text-slate-700">
        <p>
          OpenPack3D is a free, open-source platform for designing packaging in 3D: parametric
          dielines, panel-aware artwork, realistic materials and finishes, and exports for screen,
          AR and print.
        </p>
        <p>
          <b>Licence.</b> OpenPack3D is free software released under the GNU Affero General Public
          License v3.0 or later. You may use, study, modify and self-host it. If you run a modified
          version as a network service, you must offer its source code to its users.
        </p>
        <p>
          <b>Your work.</b> Designs, images, videos and files you create belong to you. There are no
          watermarks and no usage limits.
        </p>
        <p>
          <b>Privacy.</b> Projects can be kept entirely in your browser. When you sign in, data is
          stored only on the server you use.
        </p>
        <p>
          <b>Accuracy.</b> Dielines are generated from the same geometry that builds the 3D model,
          so what you see folded is what gets cut. Always approve a physical sample with your
          printer before production.
        </p>
      </div>
    </div>
  );
}
