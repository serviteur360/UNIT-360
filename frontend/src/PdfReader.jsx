import { useEffect, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();

export default function PdfReader({ data }) {
  const containerRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    let documentTask = null;
    const renderTasks = [];

    async function renderPdf() {
      setLoading(true);
      setError("");

      try {
        documentTask = pdfjsLib.getDocument({ data });
        const pdf = await documentTask.promise;

        if (cancelled) {
          await pdf.destroy();
          return;
        }

        const container = containerRef.current;
        if (!container) return;

        container.replaceChildren();

        for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
          if (cancelled) break;

          const page = await pdf.getPage(pageNumber);
          const viewport = page.getViewport({ scale: 1.25 });
          const ratio = Math.min(window.devicePixelRatio || 1, 2);

          const canvas = document.createElement("canvas");
          canvas.style.display = "block";
          canvas.style.width = "100%";
          canvas.style.height = "auto";
          canvas.style.margin = "12px auto";
          canvas.style.background = "#fff";

          canvas.width = Math.floor(viewport.width * ratio);
          canvas.height = Math.floor(viewport.height * ratio);

          container.appendChild(canvas);

          const context = canvas.getContext("2d");
          const task = page.render({
            canvasContext: context,
            viewport,
            transform: ratio !== 1
              ? [ratio, 0, 0, ratio, 0, 0]
              : null
          });

          renderTasks.push(task);
          await task.promise;
        }

        if (!cancelled) setLoading(false);
      } catch (err) {
        if (!cancelled) {
          console.error("Lecteur PDF:", err);
          setError(`${err.name || "Erreur"} : ${err.message || "Erreur PDF inconnue"}`);
          setLoading(false);
        }
      }
    }

    renderPdf();

    return () => {
      cancelled = true;
      renderTasks.forEach(task => {
        try {
          task.cancel();
        } catch {}
      });
      if (documentTask) {
        documentTask.destroy().catch(() => {});
      }
    };
  }, [data]);

  return (
    <div>
      {loading && <p>Chargement des pages du document...</p>}
      {error && <p style={{ color: "#ff9999" }}>{error}</p>}
      <div
        ref={containerRef}
        style={{
          width: "100%",
          maxHeight: "70vh",
          overflowY: "auto",
          background: "#e8ebef",
          padding: 8,
          boxSizing: "border-box"
        }}
      />
    </div>
  );
}
