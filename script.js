const DATA_URL = "data/rmfp-data.json";
const GRAPH_SETTINGS = {
  margin: { top: 88, right: 72, bottom: 72, left: 32 },
  nodeHeight: 104,
  horizontalGap: 294,
  verticalGap: 128,
  overlayGap: 24,
  rootWidth: 220,
  branchWidth: 264,
  leafWidth: 344,
};
const GRAPH_COLUMNS = [
  { depth: 1, label: "Famille m\u00e9tier propos\u00e9e", width: GRAPH_SETTINGS.branchWidth + 42 },
  { depth: 2, label: "Libell\u00e9 m\u00e9tier propos\u00e9", width: GRAPH_SETTINGS.leafWidth + 42 },
];

const elements = {
  searchInput: document.getElementById("search-input"),
  searchStatus: document.getElementById("search-status"),
  searchResultsRegion: document.getElementById("search-results-region"),
  searchResults: document.getElementById("search-results"),
  clearSearchButton: document.getElementById("clear-search"),
  graphSearchInput: document.getElementById("graph-search-input"),
  graphSearchStatus: document.getElementById("graph-search-status"),
  graphSearchResultsRegion: document.getElementById("graph-search-results-region"),
  graphSearchResults: document.getElementById("graph-search-results"),
  clearGraphSearchButton: document.getElementById("clear-graph-search"),
  collapseAllButton: document.getElementById("collapse-all"),
  expandFirstLevelButton: document.getElementById("expand-first-level"),
  treeRoot: document.getElementById("tree-root"),
  datasetBadge: document.getElementById("dataset-badge"),
  selectionSummary: document.getElementById("selection-summary"),
  selectionState: document.getElementById("selection-state"),
  detailsEmpty: document.getElementById("details-empty"),
  detailsContent: document.getElementById("details-content"),
  detailPath: document.getElementById("detail-path"),
  detailLevel: document.getElementById("detail-level"),
  detailFamily: document.getElementById("detail-family"),
  detailJob: document.getElementById("detail-job"),
  detailCode: document.getElementById("detail-code"),
  detailDocument: document.getElementById("detail-document"),
  detailOpenLink: document.getElementById("detail-open-link"),
  detailDownloadLink: document.getElementById("detail-download-link"),
  detailPdfNote: document.getElementById("detail-pdf-note"),
  graphShell: document.getElementById("graph-shell"),
  graphStage: document.getElementById("graph-stage"),
  graphSvg: document.getElementById("graph-svg"),
  graphEmpty: document.getElementById("graph-empty"),
  graphOverlay: document.getElementById("graph-overlay"),
  graphOverlayBadge: document.getElementById("graph-overlay-badge"),
  graphOverlayTitle: document.getElementById("graph-overlay-title"),
  graphOverlayPath: document.getElementById("graph-overlay-path"),
  graphTotalOffersValue: document.getElementById("graph-total-offers-value"),
  graphOfferPercentageValue: document.getElementById("graph-offer-percentage-value"),
  graphOpenLink: document.getElementById("graph-open-link"),
  graphDownloadLink: document.getElementById("graph-download-link"),
  recenterGraphButton: document.getElementById("recenter-graph"),
};

const state = {
  root: null,
  records: [],
  fallbackPdf: "pdf/sample.pdf",
  nodesById: new Map(),
  expandedIds: new Set(),
  selectedId: null,
  graphOverlayNodeId: null,
  search: {
    tree: {
      matches: [],
      query: "",
    },
    graph: {
      matches: [],
      query: "",
    },
  },
  cspOfferStatsByNodeId: new Map(),
  graphLayout: {
    width: 0,
    height: 0,
    nodeFrames: new Map(),
  },
};

bindUi();
init().catch(handleInitError);

function bindUi() {
  bindSearchUi("tree");
  bindSearchUi("graph");
  elements.collapseAllButton.addEventListener("click", () => collapseAll());
  elements.expandFirstLevelButton.addEventListener("click", () => expandFirstLevel());
  elements.recenterGraphButton.addEventListener("click", recenterGraphOnCurrentTarget);
  elements.treeRoot.addEventListener("click", onTreeClick);
  document.addEventListener("click", onDocumentClick);
  window.addEventListener("resize", onWindowResize);
}

function bindSearchUi(context) {
  const searchElements = getSearchElements(context);
  if (!searchElements.input || !searchElements.results || !searchElements.clearButton) {
    return;
  }

  searchElements.input.addEventListener("input", (event) => onSearchInput(event, context));
  searchElements.input.addEventListener("keydown", (event) => onSearchKeyDown(event, context));
  searchElements.clearButton.addEventListener("click", () => clearSearch(context));
  searchElements.results.addEventListener("click", (event) => onSearchResultClick(event, context));
}

async function init() {
  setBadge("Chargement", "info");
  updateStatus("Chargement des donn\u00e9es...");

  const response = await fetch(DATA_URL, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Chargement impossible : ${response.status}`);
  }

  const dataset = await response.json();
  prepareDataset(dataset);
  collapseAll(false);
  render({ centerNodeId: getDefaultGraphTargetId() });
  setBadge(`${state.records.length} m\u00e9tiers`, "success");
  updateStatus(getDefaultStatusText());
}

function prepareDataset(dataset) {
  state.fallbackPdf = dataset.fallbackPdf || dataset.meta?.fallback_pdf || state.fallbackPdf;
  state.nodesById = new Map();
  state.root = annotateNode(dataset.tree, null);
  state.records = (dataset.records || []).map((record) => {
    const node = state.nodesById.get(record.id);
    const path = Array.isArray(node?.path)
      ? node.path
      : Array.isArray(record.path)
        ? record.path
        : [];

    return {
      ...record,
      path,
      _search: normalizeText(
        [
          record.famille_metiers_proposee,
          record.libelle_metier_propose,
          record.code_metier_ingres,
          path.join(" "),
        ].join(" ")
      ),
    };
  });
}

function annotateNode(node, parent) {
  const children = Array.isArray(node.children) ? node.children : [];
  const annotatedNode = {
    ...node,
    parentId: parent ? parent.id : null,
    path: parent ? [...parent.path, node.name] : [node.name],
    children: [],
  };

  state.nodesById.set(annotatedNode.id, annotatedNode);

  annotatedNode.children = children.map((child) => annotateNode(child, annotatedNode));
  annotatedNode.leafCount =
    annotatedNode.children.length > 0
      ? annotatedNode.children.reduce((count, child) => count + child.leafCount, 0)
      : 1;

  return annotatedNode;
}

function onSearchInput(event, context = "tree") {
  const rawQuery = String(event.target.value || "").trim();
  const searchState = getSearchState(context);
  searchState.query = rawQuery;

  if (!rawQuery) {
    searchState.matches = [];
    renderSearchResults(context);
    updateStatus(getDefaultStatusText(), context);
    return;
  }

  const query = normalizeText(rawQuery);
  searchState.matches = state.records.filter((record) => record._search.includes(query)).slice(0, 8);
  renderSearchResults(context);

  if (searchState.matches.length) {
    updateStatus(`${searchState.matches.length} r\u00e9sultat(s) affich\u00e9(s) pour "${rawQuery}".`, context);
  } else {
    updateStatus(`Aucun r\u00e9sultat pour "${rawQuery}".`, context);
  }
}

function onSearchKeyDown(event, context = "tree") {
  const searchState = getSearchState(context);

  if (event.key === "Escape" && searchState.query) {
    clearSearch(context);
    return;
  }

  if (event.key === "Enter" && searchState.matches.length > 0) {
    event.preventDefault();
    selectRecord(searchState.matches[0], {
      focusTree: context !== "graph",
      searchContext: context,
      showGraphOverlay: context === "graph",
      updateSearchField: true,
    });
  }
}

function renderSearchResults(context = "tree") {
  const searchElements = getSearchElements(context);
  const searchState = getSearchState(context);

  searchElements.results.innerHTML = "";

  if (!searchState.query) {
    searchElements.resultsRegion.hidden = true;
    return;
  }

  const fragment = document.createDocumentFragment();

  if (searchState.matches.length === 0) {
    const emptyItem = document.createElement("li");
    emptyItem.className = "rmfp-result-item rmfp-result-item--empty";
    emptyItem.textContent = "Aucun r\u00e9sultat. Essayez un autre mot-cl\u00e9.";
    fragment.appendChild(emptyItem);
  } else {
    searchState.matches.forEach((record) => {
      const item = document.createElement("li");
      item.className = "rmfp-result-item";

      const button = document.createElement("button");
      button.type = "button";
      button.className = "rmfp-result-button";
      button.dataset.recordId = record.id;

      const title = document.createElement("span");
      title.className = "rmfp-result-title";
      title.textContent = record.libelle_metier_propose;

      const path = document.createElement("span");
      path.className = "rmfp-result-path";
      path.textContent = record.path.join(" \u2192 ");

      button.appendChild(title);
      button.appendChild(path);
      item.appendChild(button);
      fragment.appendChild(item);
    });
  }

  searchElements.results.appendChild(fragment);
  searchElements.resultsRegion.hidden = false;
}

function onSearchResultClick(event, context = "tree") {
  const button = event.target.closest("button[data-record-id]");
  if (!button) {
    return;
  }

  const record = state.records.find((item) => item.id === button.dataset.recordId);
  if (!record) {
    return;
  }

  selectRecord(record, {
    focusTree: context !== "graph",
    searchContext: context,
    showGraphOverlay: context === "graph",
    updateSearchField: true,
  });
}

function selectRecord(record, options = {}) {
  const node = state.nodesById.get(record.id);
  if (!node) {
    return;
  }

  expandPathToNode(node);
  hideSearchResults();

  if (options.updateSearchField) {
    getSearchElements(options.searchContext || "tree").input.value = record.libelle_metier_propose;
  }

  selectNode(node, {
    focusElementId: options.focusTree === false ? null : getLeafButtonId(node.id),
    centerNodeId: node.id,
    graphOverlayNodeId: options.showGraphOverlay ? node.id : null,
  });
}

function selectNode(node, options = {}) {
  state.selectedId = node.id;
  state.graphOverlayNodeId = options.graphOverlayNodeId || null;
  render({
    focusElementId: options.focusElementId || null,
    centerNodeId: options.centerNodeId || node.id,
  });
  updateStatus(`M\u00e9tier propos\u00e9 s\u00e9lectionn\u00e9 : ${node.name}.`);
}

function onTreeClick(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) {
    return;
  }

  const node = state.nodesById.get(button.dataset.nodeId);
  if (!node) {
    return;
  }

  if (button.dataset.action === "toggle") {
    toggleBranch(node, {
      focusElementId: getToggleButtonId(node.id),
      centerNodeId: node.id,
    });
    return;
  }

  if (button.dataset.action === "select") {
    hideSearchResults();
    selectNode(node, {
      focusElementId: getLeafButtonId(node.id),
      centerNodeId: node.id,
    });
  }
}

function toggleBranch(node, options = {}) {
  state.graphOverlayNodeId = null;
  const isExpanded = state.expandedIds.has(node.id);

  if (isExpanded) {
    state.expandedIds.delete(node.id);
    if (state.selectedId && isNodeInBranch(state.nodesById.get(state.selectedId), node)) {
      state.selectedId = null;
      state.graphOverlayNodeId = null;
    }
    render({
      focusElementId: options.focusElementId || null,
      centerNodeId: options.centerNodeId || node.id,
    });
    updateStatus(`Branche repli\u00e9e : ${node.name}.`);
    return;
  }

  state.expandedIds.add(node.id);
  render({
    focusElementId: options.focusElementId || null,
    centerNodeId: options.centerNodeId || node.id,
  });
  updateStatus(`Branche d\u00e9ploy\u00e9e : ${node.name}.`);
}

function collapseAll(refresh = true) {
  state.expandedIds.clear();
  state.selectedId = null;
  state.graphOverlayNodeId = null;

  if (refresh) {
    render({ centerNodeId: getDefaultGraphTargetId() });
    updateStatus(getDefaultStatusText());
  }
}

function expandFirstLevel(refresh = true) {
  state.expandedIds.clear();
  state.selectedId = null;
  state.graphOverlayNodeId = null;

  (state.root?.children || []).forEach((child) => {
    if (hasChildren(child)) {
      state.expandedIds.add(child.id);
    }
  });

  if (refresh) {
    render({ centerNodeId: getDefaultGraphTargetId() });
    updateStatus("Le premier niveau de la cartographie a \u00e9t\u00e9 d\u00e9ploy\u00e9.");
  }
}

function expandPathToNode(node) {
  let current = node;
  while (current && current.parentId) {
    const parent = state.nodesById.get(current.parentId);
    if (parent && parent.id !== state.root.id) {
      state.expandedIds.add(parent.id);
    }
    current = parent;
  }
}

function render(options = {}) {
  renderTree();
  renderDetails();
  renderGraphSafely();
  renderGraphOverlay();

  if (options.focusElementId) {
    focusElement(options.focusElementId);
  }

  if (options.centerNodeId) {
    centerGraphOnNode(options.centerNodeId);
  }
}

function renderGraphSafely() {
  try {
    renderGraph();
  } catch (error) {
    console.error("Le rendu de la vue graphique a échoué.", error);
    setGraphUnavailableState(
      "Un problème de rendu graphique est survenu. La navigation structurée reste entièrement utilisable."
    );
  }
}

function renderTree() {
  elements.treeRoot.innerHTML = "";

  const children = state.root?.children || [];
  if (children.length === 0) {
    const emptyItem = document.createElement("li");
    emptyItem.className = "rmfp-empty-state";
    emptyItem.textContent = "Aucune donn\u00e9e n'est disponible pour la cartographie.";
    elements.treeRoot.appendChild(emptyItem);
    return;
  }

  const fragment = document.createDocumentFragment();
  children.forEach((node) => {
    fragment.appendChild(createTreeItem(node));
  });

  elements.treeRoot.appendChild(fragment);
}

function createTreeItem(node) {
  const item = document.createElement("li");
  item.className = `rmfp-tree-item rmfp-tree-item--${sanitizeLevel(node.level)}`;

  const button = document.createElement("button");
  const isBranch = hasChildren(node);
  const isExpanded = state.expandedIds.has(node.id);
  const isSelected = state.selectedId === node.id;

  button.type = "button";
  button.dataset.nodeId = node.id;
  button.dataset.action = isBranch ? "toggle" : "select";
  button.id = isBranch ? getToggleButtonId(node.id) : getLeafButtonId(node.id);
  button.className = isBranch ? "rmfp-branch-toggle" : "rmfp-leaf-button";

  if (isBranch) {
    button.setAttribute("aria-expanded", String(isExpanded));
  } else {
    button.setAttribute("aria-pressed", String(isSelected));
  }

  const marker = document.createElement("span");
  marker.className = "rmfp-node-marker";
  marker.setAttribute("aria-hidden", "true");
  marker.textContent = isBranch ? (isExpanded ? "\u2212" : "+") : "\u2022";

  const text = document.createElement("span");
  text.className = "rmfp-node-text";

  const label = document.createElement("span");
  label.className = "rmfp-node-label";
  label.textContent = node.name;

  const meta = document.createElement("span");
  meta.className = "rmfp-node-meta";
  meta.textContent = getNodeMeta(node);

  text.appendChild(label);
  text.appendChild(meta);

  button.appendChild(marker);
  button.appendChild(text);
  item.appendChild(button);

  if (isBranch && isExpanded) {
    const childrenList = document.createElement("ul");
    childrenList.className = "rmfp-tree-list rmfp-tree-list--nested";
    node.children.forEach((child) => {
      childrenList.appendChild(createTreeItem(child));
    });
    item.appendChild(childrenList);
  }

  return item;
}

function renderGraph() {
  const graphUnavailable = typeof window.d3 === "undefined" || !state.root;
  elements.graphEmpty.hidden = !graphUnavailable;
  elements.graphShell.hidden = graphUnavailable;
  elements.recenterGraphButton.disabled = graphUnavailable;

  if (graphUnavailable) {
    setGraphUnavailableState(
      "La cartographie SVG ne peut pas être affichée pour le moment. La navigation structurée HTML reste entièrement utilisable."
    );
    return;
  }

  const hierarchy = createVisibleHierarchy();
  const allNodes = hierarchy.descendants();
  const nodes = allNodes.filter((node) => node.depth > 0);
  const links = hierarchy.links().filter((link) => link.source.depth > 0);

  if (nodes.length === 0) {
    setGraphUnavailableState(
      "Aucune donnée graphique n’est disponible pour le moment. La navigation structurée reste entièrement utilisable."
    );
    return;
  }

  const treeLayout = d3.tree().nodeSize([GRAPH_SETTINGS.verticalGap, GRAPH_SETTINGS.horizontalGap]);
  treeLayout(hierarchy);

  const topEdge = d3.min(nodes, (node) => node.x - GRAPH_SETTINGS.nodeHeight / 2) ?? 0;
  const bottomEdge = d3.max(nodes, (node) => node.x + GRAPH_SETTINGS.nodeHeight / 2) ?? 0;
  const maxRenderedX =
    d3.max(nodes, (node) => getGraphNodeX(node) + getGraphNodeWidth(node.data)) ?? 0;

  const width = Math.max(
    elements.graphShell.clientWidth - 2,
    GRAPH_SETTINGS.margin.left + maxRenderedX + GRAPH_SETTINGS.margin.right
  );
  const height = Math.max(
    420,
    Math.ceil(bottomEdge - topEdge + GRAPH_SETTINGS.margin.top + GRAPH_SETTINGS.margin.bottom)
  );
  const verticalOffset = GRAPH_SETTINGS.margin.top - topEdge;
  const selectedPathIds = getSelectedPathIds();
  const nodeFrames = new Map();

  const svg = d3.select(elements.graphSvg);
  svg.selectAll("*").remove();
  svg.attr("width", width).attr("height", height).attr("viewBox", [0, 0, width, height]);
  elements.graphStage.style.width = `${width}px`;
  elements.graphStage.style.height = `${height}px`;
  state.graphLayout = { width, height, nodeFrames };
  elements.graphEmpty.hidden = true;
  elements.graphShell.hidden = false;
  elements.recenterGraphButton.disabled = false;

  buildGraphDefs(svg);
  renderGraphColumns(svg, height, nodes);

  const rootGroup = svg
    .append("g")
    .attr("transform", `translate(${GRAPH_SETTINGS.margin.left}, ${verticalOffset})`);

  rootGroup
    .selectAll("path.rmfp-graph-link")
    .data(links, (link) => link.target.data.id)
    .enter()
    .append("path")
    .attr("class", (link) => {
      const classes = ["rmfp-graph-link"];
      if (selectedPathIds.has(link.source.data.id) && selectedPathIds.has(link.target.data.id)) {
        classes.push("is-path");
      }
      return classes.join(" ");
    })
    .attr("d", (link) => graphLinkPath(link));

  const nodeSelection = rootGroup
    .selectAll("g.rmfp-graph-node")
    .data(nodes, (node) => node.data.id)
    .enter()
    .append("g")
    .attr("id", (node) => getGraphNodeId(node.data.id))
    .attr("class", (node) => getGraphNodeClass(node, selectedPathIds))
    .attr("transform", (node) => `translate(${getGraphNodeX(node)}, ${node.x})`)
    .style("cursor", "pointer")
    .on("click", (event, node) => {
      event.preventDefault();
      event.stopPropagation();
      onGraphNodeClick(node.data);
    });

  nodeSelection.each((node) => {
    nodeFrames.set(node.data.id, {
      x: GRAPH_SETTINGS.margin.left + getGraphNodeX(node),
      y: verticalOffset + node.x - GRAPH_SETTINGS.nodeHeight / 2,
      width: getGraphNodeWidth(node.data),
      height: GRAPH_SETTINGS.nodeHeight,
    });
  });

  nodeSelection
    .append("rect")
    .attr("class", "rmfp-graph-card")
    .attr("x", 0)
    .attr("y", -GRAPH_SETTINGS.nodeHeight / 2)
    .attr("rx", 18)
    .attr("ry", 18)
    .attr("width", (node) => getGraphNodeWidth(node.data))
    .attr("height", GRAPH_SETTINGS.nodeHeight)
    .attr("filter", "url(#rmfp-graph-shadow)");

  nodeSelection
    .append("rect")
    .attr("class", "rmfp-graph-accent")
    .attr("x", 0)
    .attr("y", -GRAPH_SETTINGS.nodeHeight / 2)
    .attr("rx", 18)
    .attr("ry", 18)
    .attr("width", 10)
    .attr("height", GRAPH_SETTINGS.nodeHeight);

  nodeSelection
    .append("text")
    .attr("class", "rmfp-graph-eyebrow")
    .attr("x", 20)
    .attr("y", -28)
    .text((node) => getGraphNodeEyebrow(node.data));

  nodeSelection
    .append("text")
    .attr("class", "rmfp-graph-title")
    .attr("x", 20)
    .attr("y", -4);

  nodeSelection
    .append("text")
    .attr("class", "rmfp-graph-subtitle")
    .attr("x", 20)
    .attr("y", 36)
    .text((node) => getGraphNodeSummary(node.data));

  nodeSelection
    .filter((node) => !hasChildren(node.data))
    .append("circle")
    .attr("class", "rmfp-graph-status-dot")
    .attr("cx", (node) => getGraphNodeWidth(node.data) - 24)
    .attr("cy", -28)
    .attr("r", 6);

  nodeSelection.each(function renderGraphText(node) {
    const titleText = d3.select(this).select(".rmfp-graph-title");
    titleText.selectAll("tspan").remove();
    wrapSvgText(titleText, node.data.name, getGraphNodeWidth(node.data) - 44, 2);
  });
}

function setGraphUnavailableState(message) {
  state.graphLayout = { width: 0, height: 0, nodeFrames: new Map() };
  elements.graphStage.style.width = "";
  elements.graphStage.style.height = "";
  elements.graphSvg.innerHTML = "";
  elements.graphEmpty.hidden = false;
  elements.graphShell.hidden = true;
  elements.recenterGraphButton.disabled = true;

  const alertText = elements.graphEmpty.querySelector("p");
  if (alertText) {
    alertText.textContent = message;
  }

  hideGraphOverlay();
}

function buildGraphDefs(svg) {
  const defs = svg.append("defs");
  const shadow = defs
    .append("filter")
    .attr("id", "rmfp-graph-shadow")
    .attr("x", "-20%")
    .attr("y", "-30%")
    .attr("width", "160%")
    .attr("height", "180%");

  shadow
    .append("feDropShadow")
    .attr("dx", 0)
    .attr("dy", 10)
    .attr("stdDeviation", 12)
    .attr("flood-color", "#000091")
    .attr("flood-opacity", 0.08);
}

function renderGraphColumns(svg, height, nodes) {
  const columnGroup = svg.append("g").attr("class", "rmfp-graph-columns");
  const visibleDepths = new Set(nodes.map((node) => node.depth));

  GRAPH_COLUMNS.filter((column) => visibleDepths.has(column.depth)).forEach((column) => {
    const bandX = GRAPH_SETTINGS.margin.left + (column.depth - 1) * GRAPH_SETTINGS.horizontalGap - 18;
    const bandWidth = getGraphColumnWidth(column.depth);

    columnGroup
      .append("rect")
      .attr("class", `rmfp-graph-column-band rmfp-graph-column-band--${column.depth}`)
      .attr("x", bandX)
      .attr("y", 16)
      .attr("width", bandWidth)
      .attr("height", Math.max(220, height - 32))
      .attr("rx", 26)
      .attr("ry", 26);

    columnGroup
      .append("text")
      .attr("class", "rmfp-graph-column-label")
      .attr("x", bandX + 20)
      .attr("y", 42)
      .text(column.label);
  });
}

function createVisibleHierarchy() {
  return d3.hierarchy(state.root, (node) => {
    if (!hasChildren(node)) {
      return null;
    }

    if (node.id === state.root.id || state.expandedIds.has(node.id)) {
      return node.children;
    }

    return null;
  });
}

function onGraphNodeClick(node) {
  if (hasChildren(node)) {
    toggleBranch(node, { centerNodeId: node.id });
    return;
  }

  hideSearchResults();
  selectNode(node, {
    centerNodeId: node.id,
    graphOverlayNodeId: node.id,
  });
}

function onDocumentClick(event) {
  if (!state.graphOverlayNodeId || elements.graphOverlay.classList.contains("hidden")) {
    return;
  }

  const target = event.target;
  if (!(target instanceof Element)) {
    return;
  }

  if (target.closest("#graph-overlay") || target.closest("g.rmfp-graph-node")) {
    return;
  }

  closeGraphOverlay();
}

function onWindowResize() {
  if (typeof window.d3 === "undefined" || !state.root) {
    return;
  }

  window.requestAnimationFrame(() => {
    renderGraph();
    renderGraphOverlay();
    recenterGraphOnCurrentTarget();
  });
}

function renderGraphOverlay() {
  const node = state.graphOverlayNodeId ? state.nodesById.get(state.graphOverlayNodeId) : null;
  const frame = node ? state.graphLayout.nodeFrames.get(node.id) : null;

  if (!node || !frame || hasChildren(node) || elements.graphShell.hidden) {
    hideGraphOverlay();
    return;
  }

  const pdfPath = resolvePdfPath(node.file_pdf);
  const cspOfferStats = getCspOfferStats(node.id);

  elements.graphOverlayBadge.textContent = "M\u00e9tier propos\u00e9";
  elements.graphOverlayTitle.textContent = node.name;
  elements.graphOverlayPath.textContent = node.path.join(" \u2192 ");
  elements.graphTotalOffersValue.textContent = new Intl.NumberFormat("fr-FR").format(cspOfferStats.totalOffers);
  elements.graphOfferPercentageValue.textContent = `${new Intl.NumberFormat("fr-FR", {
    maximumFractionDigits: 1,
    minimumFractionDigits: 1,
  }).format(cspOfferStats.offerPercentage)} %`;
  elements.graphOpenLink.href = encodeUriSafe(pdfPath);
  elements.graphDownloadLink.href = encodeUriSafe(pdfPath);
  elements.graphDownloadLink.setAttribute("download", extractFileName(pdfPath));
  elements.graphOverlay.classList.remove("hidden");

  positionGraphOverlay(frame);
}

function hideGraphOverlay() {
  elements.graphOverlay.classList.add("hidden");
  elements.graphOverlay.style.left = "";
  elements.graphOverlay.style.top = "";
}

function closeGraphOverlay() {
  state.graphOverlayNodeId = null;
  hideGraphOverlay();
}

function positionGraphOverlay(frame) {
  window.requestAnimationFrame(() => {
    if (elements.graphOverlay.classList.contains("hidden")) {
      return;
    }

    const overlayWidth = elements.graphOverlay.offsetWidth || 320;
    const overlayHeight = elements.graphOverlay.offsetHeight || 240;
    const stageWidth = state.graphLayout.width || elements.graphStage.clientWidth;
    const stageHeight = state.graphLayout.height || elements.graphStage.clientHeight;
    const margin = 16;
    let left = frame.x + frame.width + GRAPH_SETTINGS.overlayGap;

    if (left + overlayWidth > stageWidth - margin) {
      left = frame.x - overlayWidth - GRAPH_SETTINGS.overlayGap;
    }

    if (left < margin) {
      left = Math.max(
        margin,
        Math.min(stageWidth - overlayWidth - margin, frame.x + frame.width / 2 - overlayWidth / 2)
      );
    }

    let top = frame.y + frame.height / 2 - overlayHeight / 2;
    if (top + overlayHeight > stageHeight - margin) {
      top = stageHeight - overlayHeight - margin;
    }
    if (top < margin) {
      top = margin;
    }

    elements.graphOverlay.style.left = `${Math.round(left)}px`;
    elements.graphOverlay.style.top = `${Math.round(top)}px`;
  });
}

function renderDetails() {
  const node = state.selectedId ? state.nodesById.get(state.selectedId) : null;

  if (!node) {
    elements.selectionSummary.textContent =
      "S\u00e9lectionnez un m\u00e9tier propos\u00e9 dans l'arborescence ou via la recherche.";
    elements.selectionState.textContent = "Aucune s\u00e9lection";
    elements.selectionState.className = "fr-badge rmfp-badge rmfp-badge--neutral fr-mb-0";
    elements.detailsEmpty.classList.remove("hidden");
    elements.detailsContent.classList.add("hidden");
    return;
  }

  const pdfPath = resolvePdfPath(node.file_pdf);
  const dedicatedPdf = hasDedicatedPdf(node);

  elements.selectionSummary.textContent = `M\u00e9tier propos\u00e9 s\u00e9lectionn\u00e9 : ${node.name}.`;
  elements.selectionState.textContent = node.code_metier_ingres
    ? `Code ${node.code_metier_ingres}`
    : "M\u00e9tier propos\u00e9";
  elements.selectionState.className = "fr-badge rmfp-badge rmfp-badge--info fr-mb-0";

  elements.detailPath.textContent = node.path.join(" \u2192 ");
  elements.detailLevel.textContent = "M\u00e9tier propos\u00e9";
  elements.detailFamily.textContent = node.path[1] || "Non renseign\u00e9e";
  elements.detailJob.textContent = node.path[2] || node.name || "Non renseign\u00e9";
  elements.detailCode.textContent = node.code_metier_ingres || "Non renseign\u00e9";
  elements.detailDocument.textContent = `${extractFileName(pdfPath)} (${dedicatedPdf ? "fichier sp\u00e9cifique" : "fichier standard"})`;
  elements.detailOpenLink.href = encodeUriSafe(pdfPath);
  elements.detailDownloadLink.href = encodeUriSafe(pdfPath);
  elements.detailDownloadLink.setAttribute("download", extractFileName(pdfPath));
  elements.detailPdfNote.textContent =
    "Le document PDF s'ouvre dans un nouvel onglet. Ces PDF ne sont pas inclus dans la premi\u00e8re d\u00e9claration d'accessibilit\u00e9 du service web.";

  elements.detailsEmpty.classList.add("hidden");
  elements.detailsContent.classList.remove("hidden");
}

function handleInitError(error) {
  console.error(error);
  setBadge("Erreur", "error");
  updateStatus("Impossible de charger les donn\u00e9es JSON.");
  elements.searchInput.disabled = true;
  elements.graphSearchInput.disabled = true;
  elements.clearSearchButton.disabled = true;
  elements.clearGraphSearchButton.disabled = true;
  elements.collapseAllButton.disabled = true;
  elements.expandFirstLevelButton.disabled = true;
  elements.recenterGraphButton.disabled = true;
  state.graphOverlayNodeId = null;
  elements.graphEmpty.hidden = false;
  elements.graphShell.hidden = true;
  elements.treeRoot.innerHTML = "";

  const errorItem = document.createElement("li");
  errorItem.className = "rmfp-empty-state";
  errorItem.textContent =
    "Le chargement des donn\u00e9es a \u00e9chou\u00e9. V\u00e9rifiez le serveur HTTP local et le fichier data/rmfp-data.json.";
  elements.treeRoot.appendChild(errorItem);
}

function clearSearch(context = "tree") {
  const searchElements = getSearchElements(context);
  searchElements.input.value = "";
  hideSearchResults(context);
  updateStatus(getDefaultStatusText(), context);
}

function hideSearchResults(context) {
  const contexts = context ? [context] : getSearchContexts();

  contexts.forEach((searchContext) => {
    const searchState = getSearchState(searchContext);
    searchState.query = "";
    searchState.matches = [];
    renderSearchResults(searchContext);
  });
}

function setBadge(text, kind) {
  elements.datasetBadge.textContent = text;
  elements.datasetBadge.className = `fr-badge rmfp-badge rmfp-badge--${kind} fr-mb-0`;
}

function updateStatus(message, context) {
  const contexts = context ? [context] : getSearchContexts();

  contexts.forEach((searchContext) => {
    getSearchElements(searchContext).status.textContent = message;
  });
}

function getDefaultStatusText() {
  return `${state.records.length} m\u00e9tier(s) disponible(s). Ouvrez une famille puis s\u00e9lectionnez un m\u00e9tier propos\u00e9 pour afficher la fiche associ\u00e9e.`;
}

function getSearchContexts() {
  return ["tree", "graph"].filter((context) => {
    const searchElements = getSearchElements(context);
    return searchElements.input && searchElements.status && searchElements.resultsRegion && searchElements.results;
  });
}

function getSearchState(context) {
  return state.search[context] || state.search.tree;
}

function getSearchElements(context) {
  if (context === "graph") {
    return {
      input: elements.graphSearchInput,
      status: elements.graphSearchStatus,
      resultsRegion: elements.graphSearchResultsRegion,
      results: elements.graphSearchResults,
      clearButton: elements.clearGraphSearchButton,
    };
  }

  return {
    input: elements.searchInput,
    status: elements.searchStatus,
    resultsRegion: elements.searchResultsRegion,
    results: elements.searchResults,
    clearButton: elements.clearSearchButton,
  };
}

function getNodeMeta(node) {
  const level = getCompactLevelLabel(node);
  if (hasChildren(node)) {
    return `${level} \u00b7 ${node.leafCount} m\u00e9tier(s)`;
  }

  return node.code_metier_ingres ? `${level} \u00b7 ${node.code_metier_ingres}` : level;
}

function getCompactLevelLabel(node) {
  switch (node.level) {
    case "root":
      return "Vue";
    case "famille_metier_proposee":
      return "Famille";
    case "metier_propose":
      return "M\u00e9tier";
    default:
      return "Niveau";
  }
}

function getSelectedPathIds() {
  const ids = new Set();
  let current = state.selectedId ? state.nodesById.get(state.selectedId) : null;

  while (current) {
    ids.add(current.id);
    current = current.parentId ? state.nodesById.get(current.parentId) : null;
  }

  return ids;
}

function getGraphNodeClass(node, selectedPathIds) {
  const classes = ["rmfp-graph-node", `rmfp-graph-node--${sanitizeLevel(node.data.level)}`];

  if (selectedPathIds.has(node.data.id)) {
    classes.push("is-path");
  }

  if (state.selectedId === node.data.id) {
    classes.push("is-selected");
  }

  if (!hasChildren(node.data)) {
    classes.push("is-leaf");
  }

  if (!hasChildren(node.data) && hasDedicatedPdf(node.data)) {
    classes.push("has-dedicated-pdf");
  }

  return classes.join(" ");
}

function getGraphColumnWidth(depth) {
  return GRAPH_COLUMNS.find((column) => column.depth === depth)?.width || (GRAPH_SETTINGS.branchWidth + 42);
}

function getGraphNodeWidth(node) {
  if (node.level === "root") {
    return GRAPH_SETTINGS.rootWidth;
  }

  if (!hasChildren(node)) {
    return GRAPH_SETTINGS.leafWidth;
  }

  return GRAPH_SETTINGS.branchWidth;
}

function getGraphNodeX(node) {
  return Math.max(0, node.y - GRAPH_SETTINGS.horizontalGap);
}

function getGraphNodeEyebrow(node) {
  return getCompactLevelLabel(node).toUpperCase();
}

function getGraphNodeSummary(node) {
  if (hasChildren(node)) {
    return `${node.leafCount} m\u00e9tier(s) rattach\u00e9(s)`;
  }

  return node.code_metier_ingres ? `Code INGRES ${node.code_metier_ingres}` : "Code INGRES non renseign\u00e9";
}

function graphLinkPath(link) {
  const sourceX = getGraphNodeX(link.source) + getGraphNodeWidth(link.source.data);
  const sourceY = link.source.x;
  const targetX = getGraphNodeX(link.target);
  const targetY = link.target.x;
  const delta = Math.max(44, Math.min(96, (targetX - sourceX) / 2));
  const sourceControlX = sourceX + delta;
  const targetControlX = targetX - delta * 0.7;

  return `M${sourceX},${sourceY} C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`;
}

function wrapSvgText(textSelection, text, width, maxLines = 2) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  if (!words.length) {
    return;
  }

  const x = Number(textSelection.attr("x")) || 0;
  const measurement = textSelection
    .append("tspan")
    .attr("x", x)
    .attr("dy", 0)
    .style("visibility", "hidden");
  const measurementNode = measurement.node();

  if (!canMeasureSvgText(measurementNode)) {
    measurement.remove();
    renderSvgTextFallback(textSelection, String(text || ""), maxLines, x);
    return;
  }

  const lines = [];
  let index = 0;

  try {
    while (index < words.length && lines.length < maxLines) {
      let line = words[index];
      index += 1;

      while (index < words.length) {
        const candidate = `${line} ${words[index]}`;
        measurement.text(candidate);
        if (measurementNode.getComputedTextLength() > width) {
          break;
        }
        line = candidate;
        index += 1;
      }

      lines.push(line);
    }

    if (index < words.length) {
      const remainingText = `${lines.pop() || ""} ${words.slice(index).join(" ")}`.trim();
      lines.push(truncateSvgText(measurement, remainingText, width));
    }
  } catch (error) {
    console.warn("Mesure SVG indisponible, repli sur une troncature simple.", error);
    measurement.remove();
    renderSvgTextFallback(textSelection, String(text || ""), maxLines, x);
    return;
  }

  measurement.remove();

  lines.forEach((line, lineIndex) => {
    textSelection
      .append("tspan")
      .attr("x", x)
      .attr("dy", lineIndex === 0 ? "0em" : "1.16em")
      .text(line);
  });
}

function truncateSvgText(measurementSelection, text, width) {
  const normalized = String(text || "").trim();
  if (!normalized) {
    return "";
  }

  measurementSelection.text(normalized);
  const measurementNode = measurementSelection.node();

  if (!canMeasureSvgText(measurementNode)) {
    return truncateTextByCharacters(normalized);
  }

  if (measurementNode.getComputedTextLength() <= width) {
    return normalized;
  }

  let shortened = normalized;
  while (shortened.length > 1) {
    shortened = shortened.slice(0, -1).trimEnd();
    measurementSelection.text(`${shortened}...`);
    if (measurementNode.getComputedTextLength() <= width) {
      return `${shortened}...`;
    }
  }

  return "...";
}

function canMeasureSvgText(node) {
  return Boolean(node && typeof node.getComputedTextLength === "function");
}

function renderSvgTextFallback(textSelection, text, maxLines, x) {
  const trimmed = String(text || "").trim();
  if (!trimmed) {
    return;
  }

  if (maxLines <= 1) {
    textSelection
      .append("tspan")
      .attr("x", x)
      .attr("dy", "0em")
      .text(truncateTextByCharacters(trimmed));
    return;
  }

  const firstLineLength = 32;
  const firstLine = trimmed.slice(0, firstLineLength).trim();
  const remaining = trimmed.slice(firstLineLength).trim();
  const secondLine = remaining ? truncateTextByCharacters(remaining, 28) : "";

  [firstLine, secondLine].filter(Boolean).forEach((line, lineIndex) => {
    textSelection
      .append("tspan")
      .attr("x", x)
      .attr("dy", lineIndex === 0 ? "0em" : "1.16em")
      .text(line);
  });
}

function truncateTextByCharacters(text, maxLength = 30) {
  const normalized = String(text || "").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, Math.max(1, maxLength - 3)).trimEnd()}...`;
}

function getCspOfferStats(nodeId) {
  if (!state.cspOfferStatsByNodeId.has(nodeId)) {
    state.cspOfferStatsByNodeId.set(nodeId, {
      offerPercentage: Math.round((Math.random() * 3.5 + 0.5) * 10) / 10,
      totalOffers: getRandomInteger(100, 800),
    });
  }

  return state.cspOfferStatsByNodeId.get(nodeId);
}

function getRandomInteger(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function hasDedicatedPdf(node) {
  return Boolean(node.file_pdf && String(node.file_pdf).trim() && node.file_pdf !== state.fallbackPdf);
}

function hasChildren(node) {
  return Array.isArray(node.children) && node.children.length > 0;
}

function isNodeInBranch(node, branch) {
  let current = node;

  while (current) {
    if (current.id === branch.id) {
      return true;
    }

    current = current.parentId ? state.nodesById.get(current.parentId) : null;
  }

  return false;
}

function resolvePdfPath(filePdf) {
  return filePdf && String(filePdf).trim() ? String(filePdf).trim() : state.fallbackPdf;
}

function encodeUriSafe(path) {
  return /^(https?:)?\/\//i.test(path) ? path : encodeURI(path);
}

function extractFileName(path) {
  return String(path || "").split(/[\\/]/).pop() || "document.pdf";
}

function getToggleButtonId(nodeId) {
  return `toggle-${nodeId}`;
}

function getLeafButtonId(nodeId) {
  return `leaf-${nodeId}`;
}

function getGraphNodeId(nodeId) {
  return `graph-node-${nodeId}`;
}

function focusElement(elementId) {
  window.requestAnimationFrame(() => {
    const element = document.getElementById(elementId);
    if (!element) {
      return;
    }

    try {
      element.focus({ preventScroll: true });
    } catch (error) {
      element.focus();
    }

    element.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  });
}

function centerGraphOnNode(nodeId) {
  window.requestAnimationFrame(() => {
    if (elements.graphShell.hidden) {
      return;
    }

    const nodeElement = nodeId ? document.getElementById(getGraphNodeId(nodeId)) : null;
    if (!nodeElement) {
      return;
    }

    const shellRect = elements.graphShell.getBoundingClientRect();
    const nodeRect = nodeElement.getBoundingClientRect();
    const nextLeft =
      elements.graphShell.scrollLeft +
      (nodeRect.left - shellRect.left) -
      (elements.graphShell.clientWidth / 2 - nodeRect.width / 2);
    const nextTop =
      elements.graphShell.scrollTop +
      (nodeRect.top - shellRect.top) -
      (elements.graphShell.clientHeight / 2 - nodeRect.height / 2);

    elements.graphShell.scrollTo({
      left: Math.max(0, nextLeft),
      top: Math.max(0, nextTop),
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  });
}

function recenterGraphOnCurrentTarget() {
  const targetId = state.selectedId || getDefaultGraphTargetId();
  if (targetId) {
    centerGraphOnNode(targetId);
  }
}

function getDefaultGraphTargetId() {
  return state.root?.children?.[0]?.id || null;
}

function sanitizeLevel(value) {
  return String(value || "unknown").replace(/[^a-z0-9_-]/gi, "_");
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
