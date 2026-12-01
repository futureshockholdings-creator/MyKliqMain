import html2canvas from "html2canvas";

/** Render an unclipped export without resizing or scrolling the live pyramid. */
export async function capturePyramid(element: HTMLDivElement): Promise<string> {
  if (document.fonts) await document.fonts.ready;

  const styles = getComputedStyle(element);
  const leftPadding = parseFloat(styles.paddingLeft) || 0;
  const rightPadding = parseFloat(styles.paddingRight) || 0;
  const widestRow = Math.max(0, ...Array.from(
    element.querySelectorAll<HTMLElement>("[data-pyramid-row]"),
    row => {
      const members = Array.from(row.children);
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      // Export labels can use their full 100px width even when their original
      // truncated text occupied less space.
      const expandedWidth = members.reduce((width, member) =>
        width + Math.max(100, member.getBoundingClientRect().width), 0
      ) + Math.max(0, members.length - 1) * gap;
      return Math.max(expandedWidth, row.scrollWidth, row.getBoundingClientRect().width);
    },
  ));
  const exportWidth = Math.ceil(Math.max(
    element.getBoundingClientRect().width,
    widestRow + leftPadding + rightPadding + 36,
  ));

  const canvas = await html2canvas(element, {
    backgroundColor: null,
    useCORS: true,
    allowTaint: true,
    scale: 2,
    logging: false,
    scrollX: 0,
    scrollY: 0,
    onclone: (clonedDocument, clonedPyramid) => {
      // Only the export copy leaves the page's scroll/overflow containers.
      clonedDocument.body.appendChild(clonedPyramid);
      Object.assign(clonedPyramid.style, {
        position: "absolute",
        left: "0",
        top: "0",
        margin: "0",
        width: `${exportWidth}px`,
        minWidth: `${exportWidth}px`,
        maxWidth: "none",
        height: "auto",
        maxHeight: "none",
        overflow: "visible",
        boxSizing: "border-box",
        paddingLeft: `${leftPadding + 16}px`,
        paddingRight: `${rightPadding + 16}px`,
        paddingTop: `${(parseFloat(styles.paddingTop) || 0) + 16}px`,
        paddingBottom: `${(parseFloat(styles.paddingBottom) || 0) + 16}px`,
        fontFamily: styles.fontFamily,
      });

      clonedPyramid.querySelectorAll("[data-pyramid-controls]").forEach(node => node.remove());
      clonedPyramid.querySelectorAll<HTMLElement>("[data-pyramid-name]").forEach(name => {
        Object.assign(name.style, {
          whiteSpace: "normal",
          overflow: "visible",
          textOverflow: "clip",
          overflowWrap: "anywhere",
          width: "100px",
          lineHeight: "1.6",
          paddingBottom: "4px",
        });
      });
      const title = clonedPyramid.querySelector<HTMLElement>("[data-pyramid-title]");
      if (title) Object.assign(title.style, { lineHeight: "1.6", paddingBlock: "4px", overflowWrap: "anywhere" });

      // Give the count its own centered box instead of relying on the inline
      // badge baseline, which html2canvas can offset when rendering text.
      const header = clonedPyramid.querySelector<HTMLElement>("[data-pyramid-header]");
      if (header) Object.assign(header.style, {
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        textAlign: "center",
      });
      const count = clonedPyramid.querySelector<HTMLElement>("[data-pyramid-count]");
      if (count) Object.assign(count.style, {
        display: "block",
        flexShrink: "0",
        width: "max-content",
        maxWidth: "100%",
        marginLeft: "auto",
        marginRight: "auto",
        padding: "4px 10px",
        lineHeight: "1.6",
        textAlign: "center",
      });

      // Avoid capturing a drag, hover enlargement, or hold animation mid-frame.
      const exportStyles = clonedDocument.createElement("style");
      exportStyles.textContent = `
        [data-pyramid-capture-root], [data-pyramid-capture-root] * {
          animation: none !important;
          transition: none !important;
          transform: none !important;
        }
      `;
      clonedDocument.head.appendChild(exportStyles);
    },
  });
  return canvas.toDataURL("image/png");
}
