# Pulling a node in the graph

Date: 2026-12-25. Amends the knowledge graph design (`2026-09-29-personal-workspace-knowledge-graph-design.md`), D7, §10.2 and §10.3, and the frontend design language §9.

## 1. What changes

On the graph page, and the demo's full graph, a node can be pulled. The nodes nearest it by links follow, up to 60 in all; let go, they swing back. A press that travels under 4px (10px for a finger or a pen, which roll as they tap) is still a click, and the keyboard is unaffected. A node on its way home can be caught again, or clicked open. One pointer at a time: a second finger is ignored until the first is lifted. The small graph in the document inspector does not have it.

## 2. The server still decides the drawing

D7 put layout on the server so that the same graph always looks the same. That holds. The motion (`src/lib/graph/motion.ts`) is springs whose resting state is the server's layout: a link's natural length is the distance the layout gave it, and each node is pulled to its own place. It ends at those coordinates exactly.

On release the links slacken over 40 steps, leaving only the pull home. A link knows its length and not its direction, so a node could otherwise settle folded to the wrong side of its neighbour.

What D7 gives up: the browser runs a small force simulation, so `d3-force` is needed there too.

## 3. Drawing it

The graph itself is not touched while a node is pulled. The nodes in motion are hidden in it and drawn on a canvas above it, in colours read from the drawing; only the node in hand keeps its label, dimmed nodes stay dimmed, and the focused document is without its halo until it is home.

Measured in Chrome at 2x on 1000 nodes and 737 links, moving the nodes in the SVG took about 550ms a frame, nearly all of it the GPU redrawing. The canvas costs the page about 1.5ms a frame and redraws nothing beneath it.

Dimming was the other cost, and was there before: about 950 links each fading its own `opacity` held a plain hover near 6 frames a second. Nodes are now dimmed by fill and stroke opacity, at once; hover measures 27 to 47.

## 4. Reduced motion

The node still follows the pointer, which is the reader's own movement. Let go, it is back at once.

## 5. Tried and dropped

Unfolding the graph from its middle when the page opens, as ctsai.dev does. On a real graph of 1000 nodes it ran at about two frames a second, so it was seen as a stall and not as motion.

## 6. The graph arriving

Added 2026-12-27. When the full graph opens it fades in and grows from 96% to its size, once, in 300ms, and is then still. The whole drawing moves as one picture: no node is moved, so §2 holds and the cost in §5 does not return. Changing a filter does not replay it. With reduced motion the global rule shows the graph at once. The small graph in the inspector does not have it.

Label size is measured from the frame around the drawing, because the drawing itself is still growing when it is first measured.

Measured in headed Chromium at 2x on 1000 nodes, eight openings with it and eight without: click to graph took 328 to 385ms with it and 329 to 385ms without, and the first 300ms held 17 to 20 frames either way. These count the page's own frames, not what the GPU presented.
