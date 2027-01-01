import type { Page } from "@playwright/test";

export interface CaptionBox {
  top: number;
  bottom: number;
  // The caption's font size.
  size: number;
}

interface TreeNode {
  backendNodeId: number;
  nodeName: string;
  children?: TreeNode[];
  shadowRoots?: TreeNode[];
}

function findVideo(node: TreeNode): TreeNode | undefined {
  if (node.nodeName === "VIDEO") return node;
  return [...(node.children ?? []), ...(node.shadowRoots ?? [])].map(findVideo).find(Boolean);
}

// Runs inside the video's own tree.
const measure = `function () {
  return [...this.querySelectorAll('[pseudo="cue"]')].map((cue) => {
    const { top, bottom } = cue.getBoundingClientRect();
    return { top, bottom, size: parseFloat(getComputedStyle(cue).fontSize) };
  });
}`;

// Where the browser draws each caption on the page, top down: the boxes of the cues inside the video's own shadow
// tree, which only Chrome's DevTools protocol can reach. They are found and measured in one step inside that tree,
// which stays: a caption whose time ends is taken out of it, and could not be measured a step later.
export async function captionBoxes(page: Page): Promise<CaptionBox[]> {
  const session = await page.context().newCDPSession(page);
  const { root } = await session.send("DOM.getDocument", { depth: -1, pierce: true });
  const tree = findVideo(root)?.shadowRoots?.[0];
  if (!tree) throw new Error("No video to look for captions in");
  const { object } = await session.send("DOM.resolveNode", { backendNodeId: tree.backendNodeId });
  if (!object.objectId) throw new Error("The video's own tree could not be reached");
  const { result, exceptionDetails } = await session.send("Runtime.callFunctionOn", { objectId: object.objectId, functionDeclaration: measure, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.text);
  await session.detach();
  return (result.value as CaptionBox[]).sort((one, other) => one.top - other.top);
}

export async function captionBox(page: Page): Promise<CaptionBox | undefined> {
  return (await captionBoxes(page))[0];
}
