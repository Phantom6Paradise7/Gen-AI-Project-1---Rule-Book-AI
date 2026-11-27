/* RuleBook AI Frontend Controller */

const MODE_META = {
  ask: {
    label: "Ask Rulebook",
    placeholder: "Ask a question about your uploaded rulebooks...",
    suggestions: [
      "What are the eligibility requirements in the uploaded rulebook?",
      "What documentation is required to submit an appeal?",
      "Are there any exceptions to the standard policy rules?",
      "What happens if a deadline is missed?",
    ],
  },
  explain: {
    label: "Explain Simply",
    placeholder: "Paste a rule or ask a question to get a plain-language explanation...",
    suggestions: [
      "Explain the compliance obligations in simple everyday language",
      "Break down the penalty provisions step by step",
      "Explain the exceptions clause as if I am a first-time reader",
      "What does the termination or revocation rule actually mean in practice?",
    ],
  },
  summarize: {
    label: "Rule Summarizer",
    placeholder: "Ask to summarize a chapter, topic, or the entire uploaded rulebook...",
    suggestions: [
      "Summarize the entire rulebook into key takeaways",
      "Summarize all obligations and responsibilities",
      "Give me an executive summary of the enforcement section",
      "Summarize the main chapters and their core rules",
    ],
  },
  compare: {
    label: "Rule Comparison",
    placeholder: "Ask to compare two rules, e.g. 'Compare Rule A and Rule B'...",
    suggestions: [
      "Compare standard approval vs expedited approval rules",
      "Compare employee rules vs contractor obligations",
      "Are there any conflicting provisions across the uploaded rules?",
      "Compare minor vs major violation penalties",
    ],
  },
  scenario: {
    label: "Scenario Analysis",
    placeholder: "Describe a hypothetical situation to check which rules apply...",
    suggestions: [
      "If a member submits a request 3 days after the deadline due to an emergency, which rules apply?",
      "Suppose an employee discloses internal policy data to a vendor — what rules and penalties apply?",
      "A new applicant lacks one required document. Are any waivers or exceptions available?",
      "If two departments disagree on a compliance threshold, which rule takes precedence?",
    ],
  },
  important: {
    label: "Important Rules",
    placeholder: "Ask to extract mandatory rules, restrictions, deadlines, and penalties...",
    suggestions: [
      "Extract all mandatory rules, restrictions, deadlines, and penalties",
      "List every prohibition and zero-tolerance rule in the document",
      "Extract all numerical deadlines, waiting periods, and fees",
      "List all exceptions and conditions attached to the core rules",
    ],
  },
};

const state = {
  mode: "ask",
  sessionId: null,
  documents: [],
  activeDocIds: new Set(),
  selectedDocId: null,
  sessions: [],
  messages: [],
  citations: [],
  isBusy: false,
  health: null,
  autoHighlightSources: true,
  showCompactSuggestions: true,
};

// DOM References
const el = {
  leftSidebar: document.getElementById("leftSidebar"),
  rightSidebar: document.getElementById("rightSidebar"),
  mobileBackdrop: document.getElementById("mobileBackdrop"),
  openLeftSidebarBtn: document.getElementById("openLeftSidebarBtn"),
  closeLeftSidebarBtn: document.getElementById("closeLeftSidebarBtn"),
  openRightSidebarBtn: document.getElementById("openRightSidebarBtn"),
  closeRightSidebarBtn: document.getElementById("closeRightSidebarBtn"),
  newChatBtn: document.getElementById("newChatBtn"),
  navItems: document.querySelectorAll(".left-nav .nav-item"),
  navPanels: {
    chat: document.getElementById("navSectionChat"),
    documents: document.getElementById("navSectionDocuments"),
    knowledge: document.getElementById("navSectionKnowledge"),
    settings: document.getElementById("navSectionSettings"),
  },
  chatHistoryList: document.getElementById("chatHistoryList"),
  leftDocsList: document.getElementById("leftDocsList"),
  historyCountBadge: document.getElementById("historyCountBadge"),
  docsCountBadge: document.getElementById("docsCountBadge"),
  kbDocCount: document.getElementById("kbDocCount"),
  kbChunkCount: document.getElementById("kbChunkCount"),
  kbDimCount: document.getElementById("kbDimCount"),
  kbSelectAllDocsBtn: document.getElementById("kbSelectAllDocsBtn"),
  settingsApiStatus: document.getElementById("settingsApiStatus"),
  settingsModelName: document.getElementById("settingsModelName"),
  settingsEmbedModel: document.getElementById("settingsEmbedModel"),
  settingsMaxFile: document.getElementById("settingsMaxFile"),
  connectionPill: document.getElementById("connectionPill"),
  connectionLabel: document.getElementById("connectionLabel"),
  activeSessionTitle: document.getElementById("activeSessionTitle"),
  activeDocsCounter: document.getElementById("activeDocsCounter"),
  modePills: document.querySelectorAll(".mode-pill"),
  alertBanner: document.getElementById("alertBanner"),
  alertIcon: document.getElementById("alertIcon"),
  alertText: document.getElementById("alertText"),
  dismissAlertBtn: document.getElementById("dismissAlertBtn"),
  chatFeed: document.getElementById("chatFeed"),
  welcomeView: document.getElementById("welcomeView"),
  welcomeDropZone: document.getElementById("welcomeDropZone"),
  welcomeMaxSize: document.getElementById("welcomeMaxSize"),
  suggestedQuestions: document.getElementById("suggestedQuestions"),
  compactSuggestions: document.getElementById("compactSuggestions"),
  messagesContainer: document.getElementById("messagesContainer"),
  typingIndicator: document.getElementById("typingIndicator"),
  chatForm: document.getElementById("chatForm"),
  questionInput: document.getElementById("questionInput"),
  sendBtn: document.getElementById("sendBtn"),
  composerModeLabel: document.getElementById("composerModeLabel"),
  hiddenFileInput: document.getElementById("hiddenFileInput"),
  topUploadBtn: document.getElementById("topUploadBtn"),
  composerUploadBtn: document.getElementById("composerUploadBtn"),
  sidebarUploadTrigger: document.getElementById("sidebarUploadTrigger"),
  modalDropZone: document.getElementById("modalDropZone"),
  uploadProgressArea: document.getElementById("uploadProgressArea"),
  uploadProgressText: document.getElementById("uploadProgressText"),
  activeDocsList: document.getElementById("activeDocsList"),
  toggleAllActiveBtn: document.getElementById("toggleAllActiveBtn"),
  docInfoCard: document.getElementById("docInfoCard"),
  retrievedSourcesList: document.getElementById("retrievedSourcesList"),
  citationCountBadge: document.getElementById("citationCountBadge"),
  previewModalTitle: document.getElementById("previewModalTitle"),
  previewModalMeta: document.getElementById("previewModalMeta"),
  previewSectionsWrap: document.getElementById("previewSectionsWrap"),
  previewTextBody: document.getElementById("previewTextBody"),
  previewSummarizeBtn: document.getElementById("previewSummarizeBtn"),
  openSummarizeModalBtn: document.getElementById("openSummarizeModalBtn"),
  summarizeForm: document.getElementById("summarizeForm"),
  summarizeDocSelect: document.getElementById("summarizeDocSelect"),
  summarizeChapterInput: document.getElementById("summarizeChapterInput"),
  openCompareModalBtn: document.getElementById("openCompareModalBtn"),
  compareForm: document.getElementById("compareForm"),
  compareRuleA: document.getElementById("compareRuleA"),
  compareRuleB: document.getElementById("compareRuleB"),
  compareDocA: document.getElementById("compareDocA"),
  compareDocB: document.getElementById("compareDocB"),
  openSettingsModalBtn: document.getElementById("openSettingsModalBtn"),
  modalModelName: document.getElementById("modalModelName"),
  modalEmbedName: document.getElementById("modalEmbedName"),
  autoOpenSourcesToggle: document.getElementById("autoOpenSourcesToggle"),
  compactSuggestionsToggle: document.getElementById("compactSuggestionsToggle"),
};

// Bootstrap Modal instances
const modals = {
  upload: new bootstrap.Modal(document.getElementById("uploadModal")),
  preview: new bootstrap.Modal(document.getElementById("previewModal")),
  summarize: new bootstrap.Modal(document.getElementById("summarizeModal")),
  compare: new bootstrap.Modal(document.getElementById("compareModal")),
  settings: new bootstrap.Modal(document.getElementById("settingsModal")),
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function showAlert(message, type = "error") {
  el.alertText.textContent = message;
  el.alertBanner.classList.remove("d-none", "success");
  if (type === "success") {
    el.alertBanner.classList.add("success");
    el.alertIcon.className = "bi bi-check-circle-fill";
  } else {
    el.alertIcon.className = "bi bi-exclamation-triangle-fill";
  }
}

function hideAlert() {
  el.alertBanner.classList.add("d-none");
}

function renderMarkdown(rawText) {
  const escaped = escapeHtml(rawText);
  const lines = escaped.split("\n");
  const html = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) {
      html.push("</ul>");
      inUl = false;
    }
    if (inOl) {
      html.push("</ol>");
      inOl = false;
    }
  };

  const formatInline = (line) => {
    let out = line
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>");
    out = out.replace(
      /\[Source\s+(\d+)\]/gi,
      (_, num) => `<button type="button" class="citation-badge" data-source-idx="${num}">Source ${num}</button>`
    );
    return out;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeLists();
      continue;
    }

    if (line.startsWith("### ")) {
      closeLists();
      html.push(`<h4>${formatInline(line.slice(4))}</h4>`);
    } else if (line.startsWith("## ")) {
      closeLists();
      html.push(`<h3>${formatInline(line.slice(3))}</h3>`);
    } else if (line.startsWith("# ")) {
      closeLists();
      html.push(`<h2>${formatInline(line.slice(2))}</h2>`);
    } else if (line.startsWith("&gt; ")) {
      closeLists();
      html.push(`<blockquote>${formatInline(line.slice(5))}</blockquote>`);
    } else if (/^[-*]\s+/.test(line)) {
      if (inOl) {
        html.push("</ol>");
        inOl = false;
      }
      if (!inUl) {
        html.push("<ul>");
        inUl = true;
      }
      html.push(`<li>${formatInline(line.replace(/^[-*]\s+/, ""))}</li>`);
    } else if (/^\d+\.\s+/.test(line)) {
      if (inUl) {
        html.push("</ul>");
        inUl = false;
      }
      if (!inOl) {
        html.push("<ol>");
        inOl = true;
      }
      html.push(`<li>${formatInline(line.replace(/^\d+\.\s+/, ""))}</li>`);
    } else {
      closeLists();
      html.push(`<p>${formatInline(line)}</p>`);
    }
  }
  closeLists();
  return html.join("");
}

async function apiFetch(url, options = {}) {
  const response = await fetch(url, options);
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const detail = data?.detail || `Request failed (${response.status})`;
    throw new Error(detail);
  }
  return data;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function setMode(mode) {
  if (!MODE_META[mode]) return;
  state.mode = mode;
  el.modePills.forEach((pill) => {
    pill.classList.toggle("active", pill.dataset.mode === mode);
  });
  const meta = MODE_META[mode];
  el.composerModeLabel.textContent = meta.label;
  el.questionInput.placeholder = meta.placeholder;
  renderSuggestions();
}

function renderSuggestions() {
  const suggestions = MODE_META[state.mode].suggestions;

  el.suggestedQuestions.innerHTML = suggestions
    .map(
      (q) =>
        `<button type="button" class="suggestion-chip" data-suggest="${escapeHtml(q)}">
          <i class="bi bi-chat-left-quote text-accent me-2"></i>${escapeHtml(q)}
        </button>`
    )
    .join("");

  el.compactSuggestions.innerHTML = suggestions
    .map(
      (q) =>
        `<button type="button" class="compact-chip" data-suggest="${escapeHtml(q)}">${escapeHtml(q)}</button>`
    )
    .join("");

  const hasMessages = state.messages.length > 0;
  el.compactSuggestions.classList.toggle(
    "d-none",
    !hasMessages || !state.showCompactSuggestions
  );
}

function renderDocuments() {
  const docs = state.documents;
  el.docsCountBadge.textContent = docs.length;
  el.kbDocCount.textContent = docs.length;

  // Keep activeDocIds synced with existing docs
  const validIds = new Set(docs.map((d) => d.id));
  for (const id of Array.from(state.activeDocIds)) {
    if (!validIds.has(id)) state.activeDocIds.delete(id);
  }
  if (state.selectedDocId && !validIds.has(state.selectedDocId)) {
    state.selectedDocId = docs[0]?.id || null;
  }
  if (!state.selectedDocId && docs.length > 0) {
    state.selectedDocId = docs[0].id;
  }

  el.activeDocsCounter.textContent = `${state.activeDocIds.size} of ${docs.length} active`;

  // Left sidebar library
  if (docs.length === 0) {
    el.leftDocsList.innerHTML = `<div class="empty-mini">No documents uploaded yet.</div>`;
    el.activeDocsList.innerHTML = `<div class="empty-mini">Upload a rulebook to activate semantic search.</div>`;
  } else {
    el.leftDocsList.innerHTML = docs
      .map(
        (doc) => `
        <div class="mini-doc-item" data-inspect-doc="${escapeHtml(doc.id)}">
          <span class="doc-type-badge">${escapeHtml(doc.file_type)}</span>
          <span class="history-title" title="${escapeHtml(doc.filename)}">${escapeHtml(doc.filename)}</span>
          <button type="button" class="icon-action-btn" data-preview-doc="${escapeHtml(doc.id)}" title="Preview">
            <i class="bi bi-eye"></i>
          </button>
          <button type="button" class="icon-action-btn delete" data-delete-doc="${escapeHtml(doc.id)}" title="Delete">
            <i class="bi bi-trash3"></i>
          </button>
        </div>`
      )
      .join("");

    el.activeDocsList.innerHTML = docs
      .map((doc) => {
        const checked = state.activeDocIds.has(doc.id) ? "checked" : "";
        return `
        <div class="active-doc-item" data-inspect-doc="${escapeHtml(doc.id)}">
          <input class="form-check-input mt-0 flex-shrink-0" type="checkbox" ${checked} data-toggle-doc="${escapeHtml(doc.id)}" aria-label="Activate ${escapeHtml(doc.filename)}" />
          <div class="flex-grow-1 min-w-0">
            <div class="history-title" title="${escapeHtml(doc.filename)}">${escapeHtml(doc.filename)}</div>
            <div class="small text-secondary" style="font-size:0.7rem;">${escapeHtml(doc.file_type)} &bull; ${doc.page_count} pg &bull; ${doc.chunk_count} chunks</div>
          </div>
          <button type="button" class="icon-action-btn" data-preview-doc="${escapeHtml(doc.id)}" title="Preview document">
            <i class="bi bi-eye"></i>
          </button>
          <button type="button" class="icon-action-btn delete" data-delete-doc="${escapeHtml(doc.id)}" title="Delete document">
            <i class="bi bi-trash3"></i>
          </button>
        </div>`;
      })
      .join("");
  }

  // Update Summarize & Compare document selects
  const optionsHtml = docs
    .map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.filename)}</option>`)
    .join("");
  el.summarizeDocSelect.innerHTML = `<option value="">All Active Documents</option>${optionsHtml}`;
  el.compareDocA.innerHTML = `<option value="">Search across all documents</option>${optionsHtml}`;
  el.compareDocB.innerHTML = `<option value="">Search across all documents</option>${optionsHtml}`;

  renderDocInfo();
}

function renderDocInfo() {
  const doc = state.documents.find((d) => d.id === state.selectedDocId);
  if (!doc) {
    el.docInfoCard.innerHTML = `<div class="empty-mini">Select or upload a document to inspect metadata and sections.</div>`;
    return;
  }

  const sections = (doc.sections || []).slice(0, 8);
  const sectionTags = sections.length
    ? sections.map((s) => `<span class="section-tag">${escapeHtml(s)}</span>`).join("")
    : `<span class="text-secondary small">No section headings detected</span>`;

  el.docInfoCard.innerHTML = `
    <div class="d-flex justify-content-between align-items-start gap-2 mb-2">
      <div class="fw-semibold small text-break">${escapeHtml(doc.filename)}</div>
      <span class="doc-type-badge">${escapeHtml(doc.file_type)}</span>
    </div>
    <div class="kb-metric"><span class="kb-label">Size</span><span class="kb-value">${formatBytes(doc.file_size)}</span></div>
    <div class="kb-metric"><span class="kb-label">Pages</span><span class="kb-value">${doc.page_count}</span></div>
    <div class="kb-metric"><span class="kb-label">Chunks</span><span class="kb-value">${doc.chunk_count}</span></div>
    <div class="mt-2 mb-2">
      <div class="section-label mb-1">Detected Sections</div>
      <div>${sectionTags}</div>
    </div>
    <button type="button" class="btn btn-xs btn-outline-accent w-100 mt-1" data-preview-doc="${escapeHtml(doc.id)}">
      <i class="bi bi-file-text me-1"></i>Open Full Preview
    </button>
  `;
}

function renderHistory() {
  const sessions = state.sessions;
  el.historyCountBadge.textContent = sessions.length;

  if (sessions.length === 0) {
    el.chatHistoryList.innerHTML = `<div class="empty-mini">No conversations yet. Ask a rulebook question to begin.</div>`;
    return;
  }

  el.chatHistoryList.innerHTML = sessions
    .map(
      (s) => `
      <div class="history-item ${s.session_id === state.sessionId ? "active" : ""}" data-load-session="${escapeHtml(s.session_id)}">
        <i class="bi bi-chat-left-text text-secondary small"></i>
        <span class="history-title" title="${escapeHtml(s.title)}">${escapeHtml(s.title)}</span>
        <button type="button" class="icon-action-btn delete" data-delete-session="${escapeHtml(s.session_id)}" title="Delete conversation">
          <i class="bi bi-trash3"></i>
        </button>
      </div>`
    )
    .join("");
}

function renderCitations(citations, highlightIdx = null) {
  state.citations = citations || [];
  el.citationCountBadge.textContent = state.citations.length;

  if (!state.citations.length) {
    el.retrievedSourcesList.innerHTML = `<div class="empty-mini">Ask a question to inspect retrieved passages and relevance scores.</div>`;
    return;
  }

  el.retrievedSourcesList.innerHTML = state.citations
    .map((c) => {
      const pct = Math.round((c.relevance_score || 0) * 100);
      const pageStr = c.page_number !== null && c.page_number !== undefined ? `Page ${c.page_number}` : "N/A";
      const highlight = highlightIdx === c.source_index ? "highlight" : "";
      return `
        <div class="source-card ${highlight}" id="source-card-${c.source_index}">
          <div class="d-flex justify-content-between align-items-center mb-1">
            <span class="badge bg-primary bg-opacity-25 text-info">Source ${c.source_index}</span>
            <span class="font-mono text-accent">${pct}% match</span>
          </div>
          <div class="source-title">${escapeHtml(c.document_name)}</div>
          <div class="source-meta">${escapeHtml(pageStr)} &bull; ${escapeHtml(c.section || "General")}</div>
          <div class="source-excerpt">${escapeHtml(c.excerpt)}</div>
          <div class="relevance-bar" title="Relevance score ${pct}%">
            <div class="relevance-fill" style="width: ${pct}%"></div>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderMessages() {
  const hasMessages = state.messages.length > 0;
  el.welcomeView.classList.toggle("d-none", hasMessages);
  el.messagesContainer.classList.toggle("d-none", !hasMessages);
  el.compactSuggestions.classList.toggle(
    "d-none",
    !hasMessages || !state.showCompactSuggestions
  );

  if (!hasMessages) {
    el.messagesContainer.innerHTML = "";
    return;
  }

  el.messagesContainer.innerHTML = state.messages
    .map((msg) => {
      const isUser = msg.role === "user";
      const modeName = MODE_META[msg.mode]?.label || "Ask Rulebook";
      const avatar = isUser
        ? `<div class="avatar avatar-user"><i class="bi bi-person-fill"></i></div>`
        : `<div class="avatar avatar-ai"><i class="bi bi-robot"></i></div>`;

      const bodyHtml = isUser
        ? `<p>${escapeHtml(msg.content).replaceAll("\n", "<br/>")}</p>`
        : renderMarkdown(msg.content);

      const citations = msg.citations || [];
      const footerHtml =
        !isUser && citations.length
          ? `<div class="inline-citations-footer">
              ${citations
                .slice(0, 4)
                .map((c) => {
                  const pg = c.page_number ? `p.${c.page_number}` : "";
                  return `<button type="button" class="citation-badge" data-source-idx="${c.source_index}">
                    [${c.source_index}] ${escapeHtml(c.document_name)} ${pg}
                  </button>`;
                })
                .join("")}
            </div>`
          : "";

      return `
        <div class="message-row ${isUser ? "user" : "assistant"}">
          ${avatar}
          <div class="message-bubble glass-card">
            <div class="message-meta">
              <strong>${isUser ? "You" : "RuleBook AI"}</strong>
              ${!isUser ? `<span class="mode-tag">${escapeHtml(modeName)}</span>` : ""}
            </div>
            <div class="message-body">${bodyHtml}</div>
            ${footerHtml}
          </div>
        </div>
      `;
    })
    .join("");

  el.chatFeed.scrollTop = el.chatFeed.scrollHeight;
}

// ---------------------------------------------------------------------------
// Actions & API Calls
// ---------------------------------------------------------------------------

async function loadHealth() {
  try {
    const data = await apiFetch("/health");
    state.health = data;
    el.kbChunkCount.textContent = data.knowledge_base?.total_chunks ?? 0;
    el.settingsModelName.textContent = data.model;
    el.settingsEmbedModel.textContent = data.embedding_model;
    el.settingsMaxFile.textContent = `${data.max_file_size_mb} MB`;
    el.welcomeMaxSize.textContent = data.max_file_size_mb;
    el.modalModelName.textContent = data.model;
    el.modalEmbedName.textContent = data.embedding_model;

    if (data.gemini_configured) {
      el.connectionPill.classList.add("online");
      el.connectionPill.classList.remove("warn");
      el.connectionLabel.textContent = `Gemini Ready (${data.model})`;
      el.settingsApiStatus.className = "badge bg-success";
      el.settingsApiStatus.textContent = "Configured";
    } else {
      el.connectionPill.classList.add("warn");
      el.connectionPill.classList.remove("online");
      el.connectionLabel.textContent = "API Key Missing";
      el.settingsApiStatus.className = "badge bg-warning text-dark";
      el.settingsApiStatus.textContent = "Missing Key";
      showAlert("GEMINI_API_KEY is not configured in .env on the server.", "error");
    }
  } catch (err) {
    el.connectionPill.classList.add("warn");
    el.connectionLabel.textContent = "Backend Offline";
    showAlert(`Unable to connect to backend: ${err.message}`);
  }
}

async function loadDocuments(selectNewlyAdded = false) {
  try {
    const prevIds = new Set(state.documents.map((d) => d.id));
    const data = await apiFetch("/documents");
    state.documents = data.documents || [];
    el.kbChunkCount.textContent = data.knowledge_base?.total_chunks ?? 0;

    if (state.activeDocIds.size === 0 && !selectNewlyAdded) {
      state.documents.forEach((d) => state.activeDocIds.add(d.id));
    } else if (selectNewlyAdded) {
      state.documents.forEach((d) => {
        if (!prevIds.has(d.id)) state.activeDocIds.add(d.id);
      });
    }
    renderDocuments();
  } catch (err) {
    showAlert(`Failed to load documents: ${err.message}`);
  }
}

async function loadHistory() {
  try {
    const data = await apiFetch("/history");
    state.sessions = data.sessions || [];
    renderHistory();
  } catch (err) {
    console.error("History load failed:", err);
  }
}

async function loadSession(sessionId) {
  try {
    const data = await apiFetch(`/history?session_id=${encodeURIComponent(sessionId)}`);
    state.sessionId = data.session.session_id;
    state.messages = data.messages || [];
    el.activeSessionTitle.textContent = data.session.title || "RuleBook Chat";

    const lastAssistant = [...state.messages].reverse().find((m) => m.role === "assistant");
    renderCitations(lastAssistant?.citations || []);
    renderMessages();
    renderHistory();
    closeMobileSidebars();
  } catch (err) {
    showAlert(`Failed to open chat session: ${err.message}`);
  }
}

function startNewChat() {
  state.sessionId = null;
  state.messages = [];
  el.activeSessionTitle.textContent = "RuleBook Assistant";
  renderCitations([]);
  renderMessages();
  renderHistory();
  closeMobileSidebars();
  el.questionInput.focus();
}

async function handleFileUpload(fileList) {
  if (!fileList || fileList.length === 0) return;
  hideAlert();

  const maxBytes = (state.health?.max_file_size_mb || 15) * 1024 * 1024;
  const allowed = [".pdf", ".docx", ".txt"];
  const formData = new FormData();
  let validCount = 0;

  for (const file of fileList) {
    const ext = "." + (file.name.split(".").pop() || "").toLowerCase();
    if (!allowed.includes(ext)) {
      showAlert(`Unsupported file '${file.name}'. Please upload PDF, DOCX, or TXT files.`);
      return;
    }
    if (file.size > maxBytes) {
      showAlert(`'${file.name}' exceeds the ${state.health?.max_file_size_mb || 15} MB limit.`);
      return;
    }
    formData.append("files", file);
    validCount++;
  }
  if (!validCount) return;

  el.uploadProgressArea.classList.remove("d-none");
  el.uploadProgressText.textContent = `Processing & indexing ${validCount} file(s)...`;

  try {
    const data = await apiFetch("/upload", {
      method: "POST",
      body: formData,
    });

    const uploaded = data.uploaded || [];
    const prevIds = new Set(state.documents.map((d) => d.id));
    state.documents = data.documents || [];
    el.kbChunkCount.textContent = data.knowledge_base?.total_chunks ?? 0;

    uploaded.forEach((doc) => {
      if (!prevIds.has(doc.id)) {
        state.activeDocIds.add(doc.id);
        state.selectedDocId = doc.id;
      }
    });

    renderDocuments();
    modals.upload.hide();

    if (data.errors && data.errors.length > 0) {
      showAlert(`Uploaded ${uploaded.length} file(s), but ${data.errors[0].filename} failed: ${data.errors[0].error}`);
    } else {
      showAlert(`Successfully indexed ${uploaded.map((d) => d.filename).join(", ")}.`, "success");
    }
  } catch (err) {
    showAlert(`Upload failed: ${err.message}`);
  } finally {
    el.uploadProgressArea.classList.add("d-none");
    el.hiddenFileInput.value = "";
  }
}

async function deleteDocument(docId) {
  const doc = state.documents.find((d) => d.id === docId);
  const label = doc ? doc.filename : docId;
  if (!window.confirm(`Remove "${label}" from RuleBook AI and its vector index?`)) return;

  try {
    const data = await apiFetch(`/documents/${encodeURIComponent(docId)}`, {
      method: "DELETE",
    });
    state.documents = data.documents || [];
    state.activeDocIds.delete(docId);
    el.kbChunkCount.textContent = data.knowledge_base?.total_chunks ?? 0;
    renderDocuments();
    showAlert(`Deleted "${label}".`, "success");
  } catch (err) {
    showAlert(`Could not delete document: ${err.message}`);
  }
}

async function openPreview(docId) {
  try {
    const data = await apiFetch(`/documents/${encodeURIComponent(docId)}/preview`);
    const doc = data.document;
    state.selectedDocId = doc.id;
    renderDocInfo();

    el.previewModalTitle.textContent = doc.filename;
    el.previewModalMeta.textContent = `${doc.file_type} • ${formatBytes(doc.file_size)} • ${doc.page_count} pages • ${doc.chunk_count} chunks`;
    el.previewTextBody.textContent = doc.preview_text || "No preview text available.";

    const sections = doc.sections || [];
    el.previewSectionsWrap.innerHTML = sections.length
      ? `<div class="section-label mb-1">Detected Chapters / Sections</div>${sections
          .map((s) => `<span class="section-tag">${escapeHtml(s)}</span>`)
          .join("")}`
      : "";

    el.previewSummarizeBtn.dataset.docId = doc.id;
    modals.preview.show();
  } catch (err) {
    showAlert(`Preview failed: ${err.message}`);
  }
}

async function sendQuestion(questionText) {
  const question = questionText.trim();
  if (!question || state.isBusy) return;
  hideAlert();

  if (state.documents.length === 0) {
    showAlert("Please upload at least one rulebook (PDF, DOCX, or TXT) before asking a question.");
    return;
  }
  if (state.activeDocIds.size === 0) {
    showAlert("Please select at least one active document in the right sidebar.");
    return;
  }

  state.isBusy = true;
  el.sendBtn.disabled = true;
  el.questionInput.value = "";
  el.questionInput.style.height = "auto";

  state.messages.push({
    role: "user",
    content: question,
    mode: state.mode,
  });
  renderMessages();
  el.typingIndicator.classList.remove("d-none");
  el.chatFeed.scrollTop = el.chatFeed.scrollHeight;

  try {
    const data = await apiFetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        mode: state.mode,
        session_id: state.sessionId,
        active_doc_ids: Array.from(state.activeDocIds),
      }),
    });

    state.sessionId = data.session_id;
    el.activeSessionTitle.textContent = data.session_title || "RuleBook Chat";
    state.messages.push({
      role: "assistant",
      content: data.answer,
      mode: data.mode,
      citations: data.citations || [],
    });

    renderCitations(
      data.citations || [],
      state.autoHighlightSources && data.citations?.length ? 1 : null
    );
    renderMessages();
    loadHistory();
  } catch (err) {
    state.messages.pop();
    renderMessages();
    showAlert(err.message);
  } finally {
    state.isBusy = false;
    el.sendBtn.disabled = false;
    el.typingIndicator.classList.add("d-none");
  }
}

async function submitSummarize(docId, chapterOrTopic) {
  if (state.isBusy) return;
  hideAlert();

  if (state.documents.length === 0) {
    showAlert("Upload a rulebook first before generating a summary.");
    return;
  }

  modals.summarize.hide();
  modals.preview.hide();

  const docName = state.documents.find((d) => d.id === docId)?.filename || "selected rulebooks";
  const userLabel = chapterOrTopic
    ? `Summarize "${chapterOrTopic}" in ${docName}`
    : `Summarize ${docName}`;

  state.isBusy = true;
  el.sendBtn.disabled = true;
  setMode("summarize");
  state.messages.push({ role: "user", content: userLabel, mode: "summarize" });
  renderMessages();
  el.typingIndicator.classList.remove("d-none");

  try {
    const data = await apiFetch("/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        doc_id: docId || null,
        chapter_or_topic: chapterOrTopic || null,
        active_doc_ids: Array.from(state.activeDocIds),
        session_id: state.sessionId,
      }),
    });

    state.sessionId = data.session_id;
    el.activeSessionTitle.textContent = data.session_title || "Rule Summary";
    state.messages.push({
      role: "assistant",
      content: data.answer,
      mode: "summarize",
      citations: data.citations || [],
    });
    renderCitations(data.citations || [], 1);
    renderMessages();
    loadHistory();
  } catch (err) {
    state.messages.pop();
    renderMessages();
    showAlert(err.message);
  } finally {
    state.isBusy = false;
    el.sendBtn.disabled = false;
    el.typingIndicator.classList.add("d-none");
  }
}

async function submitCompare(ruleA, ruleB, docIdA, docIdB) {
  if (state.isBusy) return;
  hideAlert();

  if (state.documents.length === 0) {
    showAlert("Upload a rulebook first before comparing rules.");
    return;
  }

  modals.compare.hide();
  state.isBusy = true;
  el.sendBtn.disabled = true;
  setMode("compare");

  const userLabel = `Compare Rule A: "${ruleA}" vs Rule B: "${ruleB}"`;
  state.messages.push({ role: "user", content: userLabel, mode: "compare" });
  renderMessages();
  el.typingIndicator.classList.remove("d-none");

  try {
    const data = await apiFetch("/compare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        rule_a: ruleA,
        rule_b: ruleB,
        doc_id_a: docIdA || null,
        doc_id_b: docIdB || null,
        session_id: state.sessionId,
      }),
    });

    state.sessionId = data.session_id;
    el.activeSessionTitle.textContent = data.session_title || "Rule Comparison";
    state.messages.push({
      role: "assistant",
      content: data.answer,
      mode: "compare",
      citations: data.citations || [],
    });
    renderCitations(data.citations || [], 1);
    renderMessages();
    loadHistory();
  } catch (err) {
    state.messages.pop();
    renderMessages();
    showAlert(err.message);
  } finally {
    state.isBusy = false;
    el.sendBtn.disabled = false;
    el.typingIndicator.classList.add("d-none");
  }
}

// ---------------------------------------------------------------------------
// Mobile Drawers & Drop Zones
// ---------------------------------------------------------------------------

function closeMobileSidebars() {
  el.leftSidebar.classList.remove("open");
  el.rightSidebar.classList.remove("open");
  el.mobileBackdrop.classList.add("d-none");
}

function wireDropZone(zone) {
  zone.addEventListener("click", () => el.hiddenFileInput.click());
  zone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      el.hiddenFileInput.click();
    }
  });
  ["dragenter", "dragover"].forEach((evt) => {
    zone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach((evt) => {
    zone.addEventListener(evt, (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.remove("dragover");
    });
  });
  zone.addEventListener("drop", (e) => {
    const files = e.dataTransfer?.files;
    if (files?.length) handleFileUpload(files);
  });
}

// ---------------------------------------------------------------------------
// Event Wiring
// ---------------------------------------------------------------------------

function bindEvents() {
  // Mobile sidebars
  el.openLeftSidebarBtn.addEventListener("click", () => {
    el.leftSidebar.classList.add("open");
    el.mobileBackdrop.classList.remove("d-none");
  });
  el.closeLeftSidebarBtn.addEventListener("click", closeMobileSidebars);
  el.openRightSidebarBtn.addEventListener("click", () => {
    el.rightSidebar.classList.add("open");
    el.mobileBackdrop.classList.remove("d-none");
  });
  el.closeRightSidebarBtn.addEventListener("click", closeMobileSidebars);
  el.mobileBackdrop.addEventListener("click", closeMobileSidebars);

  // Left navigation switching
  el.navItems.forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.nav;
      el.navItems.forEach((n) => n.classList.toggle("active", n === btn));
      Object.entries(el.navPanels).forEach(([key, panel]) => {
        panel.classList.toggle("d-none", key !== target);
      });
    });
  });

  // Mode pills
  el.modePills.forEach((pill) => {
    pill.addEventListener("click", () => setMode(pill.dataset.mode));
  });

  // Upload triggers
  wireDropZone(el.welcomeDropZone);
  wireDropZone(el.modalDropZone);
  el.topUploadBtn.addEventListener("click", () => modals.upload.show());
  el.composerUploadBtn.addEventListener("click", () => modals.upload.show());
  el.sidebarUploadTrigger.addEventListener("click", () => modals.upload.show());
  el.hiddenFileInput.addEventListener("change", (e) => handleFileUpload(e.target.files));

  // New chat & alert dismiss
  el.newChatBtn.addEventListener("click", startNewChat);
  el.dismissAlertBtn.addEventListener("click", hideAlert);

  // Chat submit & textarea auto-resize
  el.chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    sendQuestion(el.questionInput.value);
  });
  el.questionInput.addEventListener("input", () => {
    el.questionInput.style.height = "auto";
    el.questionInput.style.height = `${Math.min(el.questionInput.scrollHeight, 140)}px`;
  });
  el.questionInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendQuestion(el.questionInput.value);
    }
  });

  // Suggested questions click
  document.addEventListener("click", (e) => {
    const suggestBtn = e.target.closest("[data-suggest]");
    if (suggestBtn) {
      const q = suggestBtn.dataset.suggest;
      if (state.documents.length > 0 && state.activeDocIds.size > 0) {
        sendQuestion(q);
      } else {
        el.questionInput.value = q;
        el.questionInput.focus();
        showAlert("Upload a rulebook first so RuleBook AI can answer from your document.");
      }
      return;
    }

    // Citation click -> highlight & open right sidebar if mobile
    const citeBtn = e.target.closest("[data-source-idx]");
    if (citeBtn) {
      const idx = Number(citeBtn.dataset.sourceIdx);
      renderCitations(state.citations, idx);
      const card = document.getElementById(`source-card-${idx}`);
      if (card) card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      if (window.innerWidth < 1200) {
        el.rightSidebar.classList.add("open");
        el.mobileBackdrop.classList.remove("d-none");
      }
      return;
    }

    // Preview & Delete document
    const previewBtn = e.target.closest("[data-preview-doc]");
    if (previewBtn) {
      e.stopPropagation();
      openPreview(previewBtn.dataset.previewDoc);
      return;
    }

    const delDocBtn = e.target.closest("[data-delete-doc]");
    if (delDocBtn) {
      e.stopPropagation();
      deleteDocument(delDocBtn.dataset.deleteDoc);
      return;
    }

    const inspectCard = e.target.closest("[data-inspect-doc]");
    if (inspectCard && !e.target.closest("input[type='checkbox']")) {
      state.selectedDocId = inspectCard.dataset.inspectDoc;
      renderDocInfo();
      return;
    }

    // History session load / delete
    const delSessionBtn = e.target.closest("[data-delete-session]");
    if (delSessionBtn) {
      e.stopPropagation();
      const sid = delSessionBtn.dataset.deleteSession;
      apiFetch(`/history/${encodeURIComponent(sid)}`, { method: "DELETE" })
        .then(() => {
          if (state.sessionId === sid) startNewChat();
          loadHistory();
        })
        .catch((err) => showAlert(err.message));
      return;
    }

    const loadSessionEl = e.target.closest("[data-load-session]");
    if (loadSessionEl) {
      loadSession(loadSessionEl.dataset.loadSession);
    }
  });

  // Active document checkbox toggles
  el.activeDocsList.addEventListener("change", (e) => {
    const cb = e.target.closest("[data-toggle-doc]");
    if (!cb) return;
    const docId = cb.dataset.toggleDoc;
    if (cb.checked) state.activeDocIds.add(docId);
    else state.activeDocIds.delete(docId);
    el.activeDocsCounter.textContent = `${state.activeDocIds.size} of ${state.documents.length} active`;
  });

  el.toggleAllActiveBtn.addEventListener("click", () => {
    const allActive = state.activeDocIds.size === state.documents.length;
    if (allActive) state.activeDocIds.clear();
    else state.documents.forEach((d) => state.activeDocIds.add(d.id));
    renderDocuments();
  });

  el.kbSelectAllDocsBtn.addEventListener("click", () => {
    state.documents.forEach((d) => state.activeDocIds.add(d.id));
    renderDocuments();
    showAlert("All uploaded documents are now active for retrieval.", "success");
  });

  // Preview modal -> Summarize button
  el.previewSummarizeBtn.addEventListener("click", () => {
    const docId = el.previewSummarizeBtn.dataset.docId;
    submitSummarize(docId, "");
  });

  // Summarize & Compare modals
  el.openSummarizeModalBtn.addEventListener("click", () => modals.summarize.show());
  el.summarizeForm.addEventListener("submit", (e) => {
    e.preventDefault();
    submitSummarize(el.summarizeDocSelect.value, el.summarizeChapterInput.value.trim());
  });

  el.openCompareModalBtn.addEventListener("click", () => modals.compare.show());
  el.compareForm.addEventListener("submit", (e) => {
    e.preventDefault();
    submitCompare(
      el.compareRuleA.value.trim(),
      el.compareRuleB.value.trim(),
      el.compareDocA.value,
      el.compareDocB.value
    );
  });

  // Settings modal & toggles
  el.openSettingsModalBtn.addEventListener("click", () => modals.settings.show());
  el.autoOpenSourcesToggle.addEventListener("change", (e) => {
    state.autoHighlightSources = e.target.checked;
  });
  el.compactSuggestionsToggle.addEventListener("change", (e) => {
    state.showCompactSuggestions = e.target.checked;
    renderSuggestions();
  });
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

async function init() {
  bindEvents();
  setMode("ask");
  await Promise.all([loadHealth(), loadDocuments(), loadHistory()]);
}

init();
