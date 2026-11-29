// JotDown Content Module — Isolated Shadow DOM Styles & Slot Template
(function () {
  if (window.__JOTDOWN_OVERLAY_TEMPLATE__) return;

  window.__JOTDOWN_OVERLAY_TEMPLATE__ = `
      <style>
        :is(input, textarea):read-write { caret-color: auto; }

        * {
          box-sizing: border-box;
          margin: 0;
          padding: 0;
        }

        :host {
          --toolbar-ink: #2c1b60;
          --toolbar-lavender: #eee7fc;
          --toolbar-line: #e8ddf8;
        }

        .pill-container {
          position: absolute;
          pointer-events: auto;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-wrap: wrap;
          gap: 5px 9px;
          width: max-content;
          max-width: calc(100vw - 16px);
          padding: 5px;
          color: var(--toolbar-ink);
          background: #fdfbff;
          border: 1px solid #f0eaf8;
          box-shadow: 0 5px 20px #29145524;
          border-radius: 999px;
          user-select: none;
          cursor: grab;
          animation: pillEnter 0.25s cubic-bezier(0.16, 1, 0.3, 1);
          z-index: 2147483646;
        }

        @keyframes pillEnter {
          from {
            opacity: 0;
            margin-top: -10px;
          }
          to {
            opacity: 1;
            margin-top: 0;
          }
        }

        .status-badge {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          min-height: 32px;
          padding: 0 10px;
          border-radius: 999px;
          background: var(--toolbar-lavender);
          font-size: 12px;
          font-weight: 700;
          white-space: nowrap;
        }

        .dot-active {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background-color: #ef4444;
          box-shadow: 0 0 0 2px rgba(239, 68, 68, 0.2);
          animation: pulse 1.5s infinite;
        }

        .dot-paused {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background-color: #f59e0b;
        }

        @keyframes pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.5; transform: scale(1.15); }
        }

        .meta-stat {
          font-size: 12px;
          font-weight: 650;
          white-space: nowrap;
          line-height: 18px;
          border-inline-start: 1px solid var(--toolbar-line);
          padding-inline-start: 9px;
          font-variant-numeric: tabular-nums;
        }

        .btn-group {
          display: flex;
          align-items: center;
          gap: 4px;
          border-inline-start: 1px solid var(--toolbar-line);
          padding-inline-start: 8px;
          z-index: 1;
        }

        button {
          font-family: inherit;
          cursor: pointer;
          border: none;
          outline: none;
          transition: all 0.15s ease;
        }

        button:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .toolbar-action {
          position: relative;
          display: flex;
        }

        .icon-button {
          display: grid;
          place-items: center;
          width: 32px;
          height: 32px;
          border-radius: 50%;
          background: var(--toolbar-lavender);
          color: var(--toolbar-ink);
          transition: background-color 0.15s ease;
        }

        .icon-button:hover:not(:disabled),
        .icon-button[aria-expanded="true"] {
          background: #e1d5fa;
        }

        .icon-button:focus-visible {
          outline: 2px solid #7448c3;
          outline-offset: 2px;
        }

        #btn-stop {
          background: #2d1767;
          color: #fff;
        }

        #btn-stop:hover {
          background: #47278b;
        }

        .toolbar-tooltip {
          position: absolute;
          top: calc(100% + 7px);
          left: 50%;
          transform: translateX(-50%);
          padding: 5px 8px;
          border-radius: 6px;
          background: #2d1767;
          color: #fff;
          font-size: 11px;
          font-weight: 600;
          white-space: nowrap;
          visibility: hidden;
          pointer-events: none;
        }

        .toolbar-action:last-child .toolbar-tooltip {
          left: auto;
          right: 0;
          transform: none;
        }

        .toolbar-action:hover .toolbar-tooltip,
        .icon-button:focus-visible + .toolbar-tooltip {
          visibility: visible;
        }

        .live-preview {
          --preview-top: 68px;
          position: fixed;
          top: var(--preview-top);
          right: 12px;
          width: var(--preview-width, 326px);
          height: var(--preview-height, 480px);
          max-width: calc(100vw - 24px);
          max-height: max(0px, calc(100dvh - var(--preview-top) - 86px));
          z-index: 2147483645;
          pointer-events: auto;
          display: flex;
          flex-direction: column;
          gap: 8px;
          padding: 10px;
          overflow: hidden;
          border: 1px solid var(--toolbar-line);
          border-radius: 16px;
          background: #fdfbff;
          color: var(--toolbar-ink);
          box-shadow: 0 5px 20px #29145524;
          user-select: text;
        }

        .live-preview[hidden],
        .live-preview [hidden] {
          display: none;
        }

        .tooltips-above .toolbar-tooltip,
        .tooltips-above .recording-entry-popup {
          top: auto;
          bottom: calc(100% + 8px);
        }

        .live-preview-header {
          display: flex;
          align-items: center;
          gap: 6px;
        }

        .live-preview-header h2 {
          margin-inline-end: auto;
          font-size: 15px;
          font-weight: 750;
        }

        .live-preview-slide {
          font-size: 11px;
          font-weight: 700;
          white-space: nowrap;
          font-variant-numeric: tabular-nums;
        }

        .live-preview-nav {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
          align-items: center;
          gap: 6px;
        }

        .live-preview-nav button {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          justify-self: start;
        }

        #jotdown-preview-next { justify-self: end; }

        .live-preview-nav button,
        .live-preview-latest {
          padding: 5px 8px;
          border-radius: 7px;
          background: var(--toolbar-lavender);
          color: var(--toolbar-ink);
          font-size: 11px;
          font-weight: 650;
        }

        .live-preview-close {
          display: grid;
          place-items: center;
          flex: none;
          width: 24px;
          height: 24px;
          border-radius: 7px;
          background: transparent;
          color: var(--toolbar-ink);
        }

        .live-preview :is(button, textarea):focus-visible {
          outline: 2px solid #7448c3;
          outline-offset: -2px;
        }

        .live-preview :is(.live-preview-nav button, .live-preview-latest, .live-preview-close):hover:not(:disabled) {
          background: #e1d5fa;
        }

        .live-preview-content {
          display: flex;
          flex-direction: column;
          gap: 8px;
          flex: 1;
          min-height: 0;
          overflow: auto;
          overscroll-behavior: contain;
        }

        .live-preview-body {
          display: grid;
          align-content: start;
          flex: 1;
          min-height: 52px;
          gap: 8px;
          overflow: auto;
          overscroll-behavior: contain;
        }

        .live-preview img {
          display: block;
          width: 100%;
          max-height: min(230px, var(--preview-slide-height, 156px));
          object-fit: contain;
          border-radius: 10px;
          background: #f3edf9;
        }

        .live-preview-notes {
          min-width: 0;
          padding: 8px;
          border: 1px solid var(--toolbar-line);
          border-radius: 10px;
          background: #fff;
        }

        .live-preview-notes h3 {
          margin-bottom: 5px;
          font-size: 12px;
          font-weight: 700;
        }

        .live-preview-notes p {
          color: #544571;
          font-size: 13px;
          line-height: 1.55;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .live-preview-resize {
          position: absolute;
          touch-action: none;
          user-select: none;
        }

        .live-preview-resize[data-resize="left"] {
          inset: 12px auto 16px 0;
          width: 7px;
          cursor: ew-resize;
        }

        .live-preview-resize[data-resize="bottom"] {
          inset: auto 12px 0 16px;
          height: 7px;
          cursor: ns-resize;
        }

        .live-preview-resize[data-resize="corner"] {
          inset: auto auto 0 0;
          width: 16px;
          height: 16px;
          background: transparent;
          cursor: nesw-resize;
        }

        .live-preview-resize[data-resize="corner"]::after {
          content: "";
          position: absolute;
          left: 5px;
          bottom: 5px;
          width: 7px;
          height: 7px;
          border-left: 1px solid #a08ac6;
          border-bottom: 1px solid #a08ac6;
        }

        .recording-entry-popup {
          position: absolute;
          top: calc(100% + 8px);
          inset-inline-end: 0;
          z-index: 2;
          width: min(300px, calc(100vw - 16px));
          padding: 13px;
          overflow: auto;
          overscroll-behavior: contain;
          border: 1px solid var(--toolbar-line);
          border-radius: 14px;
          background: #fff;
          box-shadow: 0 5px 20px #29145524;
          cursor: auto;
          user-select: text;
        }

        .recording-entry-popup h2 {
          font-size: 14px;
          font-weight: 750;
        }

        .recording-entry-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }

        .recording-entry-popup :is([data-entry-view], [data-entry-new]) {
          padding: 4px 7px;
          border-radius: 6px;
          background: var(--toolbar-lavender);
          color: var(--toolbar-ink);
          font-size: 11px;
          font-weight: 650;
          white-space: nowrap;
        }

        .recording-entry-header [data-entry-view] { flex: none; }
        .recording-entry-popup [data-entry-new] { margin: 6px 0; }
        .recording-entry-popup :is([data-entry-view], [data-entry-new]):hover:not(:disabled) { background: #e1d5fa; }

        .recording-entry-list,
        .recording-entry-text {
          max-height: min(172px, 32dvh);
          overflow: auto;
          overscroll-behavior: contain;
        }

        .recording-entry-list { list-style: none; }

        .recording-entry-list button {
          display: flex;
          align-items: center;
          gap: 8px;
          width: 100%;
          padding: 6px;
          border-radius: 6px;
          background: transparent;
          color: var(--toolbar-ink);
          text-align: left;
          font-size: 12px;
        }

        .recording-entry-list button:hover { background: var(--toolbar-lavender); }

        .recording-entry-list time {
          flex: none;
          color: #544571;
          font-variant-numeric: tabular-nums;
        }

        .recording-entry-list span {
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
        }

        .recording-entry-text,
        .recording-entry-empty {
          padding: 4px 0;
          font-size: 12px;
          line-height: 1.5;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .recording-entry-empty:empty { display: none; }

        .recording-entry-delete {
          position: fixed;
          inset: 0;
          margin: auto;
          width: min(280px, calc(100vw - 24px));
          padding: 14px;
          border: 1px solid var(--toolbar-line);
          border-radius: 14px;
          background: #fff;
          color: var(--toolbar-ink);
          box-shadow: 0 5px 20px #29145524;
        }

        .recording-entry-delete h3 { font-size: 14px; }
        .recording-entry-delete::backdrop { background: #23143b55; }

        .capture-hidden,
        .capture-hidden .recording-entry-delete::backdrop { visibility: hidden; }

        .recording-entry-meta {
          margin: 3px 0 9px;
          color: #544571;
          font-size: 12px;
          font-variant-numeric: tabular-nums;
        }

        .recording-entry-popup textarea {
          display: block;
          width: 100%;
          resize: vertical;
          padding: 8px 9px;
          border: 1px solid var(--toolbar-line);
          border-radius: 8px;
          background: #fdfbff;
          color: var(--toolbar-ink);
          font: inherit;
          font-size: 12px;
          line-height: 1.5;
        }

        .recording-entry-popup :is(button, textarea):focus-visible {
          outline: 2px solid #7448c3;
          outline-offset: -2px;
        }

        .recording-entry-popup .modal-actions {
          margin-top: 10px;
          gap: 6px;
        }

        .recording-entry-popup .modal-btn-cancel,
        .recording-entry-save {
          padding: 6px 10px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: 650;
        }

        .recording-entry-popup .modal-btn-cancel {
          color: var(--toolbar-ink);
          border-color: var(--toolbar-line);
        }

        .recording-entry-popup .modal-btn-cancel:hover:not(:disabled) {
          background: var(--toolbar-lavender);
        }

        .recording-entry-save {
          background: #2d1767;
          color: #fff;
        }

        .recording-entry-save:hover:not(:disabled) {
          background: #47278b;
        }

        .recording-entry-error {
          margin-top: 7px;
          color: #9a294a;
          font-size: 12px;
        }

        @media (max-width: 440px) {
          .pill-container { border-radius: 20px; }
          .live-preview { --preview-top: 96px; }
        }

        @media (prefers-reduced-motion: reduce) {
          .pill-container, .dot-active { animation: none; }
          .icon-button { transition: none; }
        }

        .toast {
          position: fixed;
          top: 70px;
          left: 50%;
          transform: translateX(-50%);
          background: #0f172a;
          color: #ffffff;
          padding: 6px 14px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: 500;
          box-shadow: 0 4px 12px rgba(0,0,0,0.15);
          display: flex;
          align-items: center;
          gap: 6px;
          opacity: 0;
          transition: opacity 0.2s ease;
          pointer-events: none;
          z-index: 2147483647;
        }

        .toast.show {
          opacity: 1;
        }

        .modal-backdrop {
          position: fixed;
          top: 0;
          left: 0;
          width: 100vw;
          height: 100vh;
          background: rgba(15, 23, 42, 0.45);
          backdrop-filter: blur(2px);
          display: flex;
          align-items: center;
          justify-content: center;
          pointer-events: auto;
          z-index: 2147483648;
          animation: fadeIn 0.2s ease;
        }

        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        .confirm-modal {
          background: #ffffff;
          border-radius: 14px;
          width: 380px;
          max-width: 90vw;
          padding: 22px;
          box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.15), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
          animation: popUp 0.25s cubic-bezier(0.16, 1, 0.3, 1);
        }

        @keyframes popUp {
          from {
            opacity: 0;
            transform: scale(0.95) translateY(8px);
          }
          to {
            opacity: 1;
            transform: scale(1) translateY(0);
          }
        }

        .modal-title {
          font-size: 17px;
          font-weight: 700;
          color: #0f172a;
          margin-bottom: 8px;
        }

        .modal-body {
          font-size: 13px;
          line-height: 1.5;
          color: #475569;
          margin-bottom: 20px;
        }

        .modal-actions {
          display: flex;
          align-items: center;
          justify-content: flex-end;
          gap: 10px;
        }

        .modal-btn-cancel {
          background: #ffffff;
          color: #334155;
          border: 1px solid #cbd5e1;
          padding: 8px 14px;
          border-radius: 8px;
          font-size: 13px;
          font-weight: 600;
        }

        .modal-btn-cancel:hover {
          background: #f1f5f9;
        }

        .modal-btn-stop {
          background: #0f172a;
          color: #ffffff;
          border: 1px solid #0f172a;
          padding: 8px 16px;
          border-radius: 8px;
          font-size: 13px;
          font-weight: 600;
        }

        .modal-btn-stop:hover {
          background: #1e293b;
        }

        .meet-prompt-backdrop {
          position: fixed;
          inset: 0;
          display: grid;
          place-items: center;
          padding: 16px;
          background: rgba(24, 22, 42, 0.48);
          backdrop-filter: blur(5px);
          pointer-events: auto;
          z-index: 2147483647;
          animation: fadeIn 0.2s ease;
        }

        .meet-prompt-card {
          --meet-prompt-accent: #6216ca;
          --meet-prompt-text: #171633;
          --meet-prompt-muted: #505471;
          --meet-prompt-line: #d9d6eb;
          --meet-prompt-heading-size: 22px;
          --meet-prompt-subheading-size: 16px;
          --meet-prompt-description-size: 14px;
          --meet-prompt-padding: 16px;
          --meet-prompt-gap: 13px;
          --meet-prompt-mascot-height: 127px;
          --meet-prompt-mascot-size: 147px;
          --meet-prompt-button-height: 46px;
          --meet-prompt-icon-size: 44px;
          --meet-prompt-info-padding: 8px;
          --meet-prompt-info-gap: 8px;
          --meet-prompt-permission-gap: 17px;
          position: relative;
          inline-size: min(100%, 360px);
          max-block-size: calc(100dvh - 32px);
          overflow: auto;
          scrollbar-width: none;
          padding: var(--meet-prompt-padding) 18px;
          border: 1px solid #e6e0ef;
          border-radius: 20px;
          background: linear-gradient(150deg, #fdfaff, #f8f4fc);
          box-shadow: 0 20px 48px rgba(25, 18, 49, 0.28);
          color: var(--meet-prompt-text);
          color-scheme: light;
          font: var(--meet-prompt-description-size)/1.35 "Segoe UI", system-ui, sans-serif;
          -webkit-font-smoothing: antialiased;
          text-align: center;
          outline: none;
          animation: popUp 0.22s ease;
        }

        @media (max-height: 700px) {
          .meet-prompt-card {
            --meet-prompt-padding: 12px;
            --meet-prompt-gap: 8px;
            --meet-prompt-mascot-height: 91px;
            --meet-prompt-mascot-size: 111px;
            --meet-prompt-button-height: 44px;
            --meet-prompt-icon-size: 36px;
            --meet-prompt-info-padding: 5px;
            --meet-prompt-info-gap: 6px;
            --meet-prompt-permission-gap: 12px;
          }
        }

        .meet-prompt-panel { animation: meetPromptStepIn 0.18s ease; }

        @keyframes meetPromptStepIn {
          from { opacity: 0; transform: translateY(6px); }
          to { opacity: 1; transform: translateY(0); }
        }

        .meet-prompt-card button:focus-visible,
        .meet-prompt-card input:focus-visible {
          outline: 2px solid #9b6ce9;
          outline-offset: 2px;
        }

        .meet-prompt-close {
          position: absolute;
          top: 14px;
          right: 16px;
          z-index: 1;
          display: grid;
          width: 32px;
          height: 32px;
          place-items: center;
          border: 1px solid #e1deef;
          border-radius: 11px;
          background: #f3f0fa;
          color: var(--meet-prompt-muted);
        }

        .meet-prompt-close:hover { background: #eae4f7; }

        .meet-prompt-mascot {
          display: flex;
          align-items: center;
          justify-content: center;
          block-size: var(--meet-prompt-mascot-height);
          margin: 0 auto;
          contain: size layout;
        }

        .meet-prompt-card[data-step="invitation"] .meet-prompt-mascot {
          --meet-prompt-mascot-size: calc(var(--meet-prompt-mascot-height) - 8px);
          margin-bottom: var(--meet-prompt-gap);
        }

        .meet-prompt-mascot-art {
          position: relative;
          inline-size: var(--meet-prompt-mascot-size);
          block-size: var(--meet-prompt-mascot-size);
          pointer-events: none;
        }

        .meet-prompt-mascot-art img, .meet-prompt-mascot-body {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
        }

        .meet-prompt-mascot-body { transform-origin: 49.4% 85%; }
        .meet-prompt-mascot-shadow { transform-origin: 49.4% 86.5%; }
        .meet-prompt-mascot-halo {
          position: absolute;
          left: 49.43%;
          top: 46.49%;
          width: 144%;
          height: 144%;
          translate: -50% -50%;
          border-radius: 50%;
          background: radial-gradient(closest-side, #fff0 50%, #ffffffd9 53.5%, #efe5ffa6 57%, #cdb8ff5c 64%, #a98af92e 73%, #a98af900 84%);
          filter: blur(calc(var(--meet-prompt-mascot-size) * 0.014));
          opacity: 0.36;
        }

        .meet-prompt-title {
          color: var(--meet-prompt-text);
          font-size: var(--meet-prompt-heading-size);
          font-weight: 760;
          line-height: 1.16;
          letter-spacing: -0.045em;
        }

        .meet-prompt-card[data-step="invitation"] .meet-prompt-title {
          max-width: 260px;
          margin-inline: auto;
        }

        .meet-prompt-desc {
          margin-top: 6px;
          color: var(--meet-prompt-muted);
          font-size: var(--meet-prompt-description-size);
        }

        .meet-prompt-card[data-step="invitation"] .meet-prompt-desc {
          max-width: 280px;
          margin-inline: auto;
        }

        .meet-prompt-info-cards {
          display: grid;
          gap: var(--meet-prompt-info-gap);
          margin-top: var(--meet-prompt-gap);
          text-align: left;
        }

        .meet-prompt-info-card {
          display: flex;
          align-items: center;
          gap: 13px;
          padding: var(--meet-prompt-info-padding) 13px;
          border-radius: 14px;
          background: #f0e9fa;
        }

        .meet-prompt-info-icon {
          display: grid;
          flex: 0 0 var(--meet-prompt-icon-size);
          block-size: var(--meet-prompt-icon-size);
          place-items: center;
          border-radius: 10px;
          background: #e8dcf8;
          color: var(--meet-prompt-accent);
        }

        .meet-prompt-info-icon svg { width: 56%; height: 56%; }

        .meet-prompt-info-card h3,
        .meet-prompt-notice strong {
          font-size: var(--meet-prompt-subheading-size);
          font-weight: 740;
          line-height: 1.2;
        }

        .meet-prompt-info-card p { margin-top: 2px; line-height: 1.33; }

        .meet-prompt-field {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-top: 4px;
          padding: 7px 14px;
          border: 1px solid var(--meet-prompt-line);
          border-radius: 14px;
          text-align: left;
        }

        .meet-prompt-field > div { flex: 1; min-width: 0; }
        .meet-prompt-label { display: block; color: var(--meet-prompt-muted); line-height: 1.25; }

        .meet-prompt-input {
          display: block;
          width: 100%;
          min-width: 0;
          padding: 0;
          border: 0;
          background: transparent;
          color: inherit;
          font-family: inherit;
          font-size: var(--meet-prompt-subheading-size);
          font-weight: 700;
          line-height: 1.4;
          text-overflow: ellipsis;
        }

        .meet-prompt-input:read-write { caret-color: var(--meet-prompt-accent); }
        .meet-prompt-input:read-only { cursor: default; }
        .meet-prompt-input::placeholder {
          color: var(--meet-prompt-muted);
          font-size: var(--meet-prompt-description-size);
          font-weight: 400;
        }
        .meet-prompt-card .meet-prompt-input:focus-visible { outline: none; }

        .meet-prompt-consent {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          margin-top: var(--meet-prompt-permission-gap);
          padding-inline: 7px;
          color: var(--meet-prompt-text);
          text-align: left;
          cursor: pointer;
        }

        .meet-prompt-consent input {
          flex: none;
          width: 17px;
          height: 17px;
          margin-top: 2px;
          accent-color: var(--meet-prompt-accent);
        }

        .meet-prompt-notice {
          display: grid;
          gap: 5px;
          margin-top: var(--meet-prompt-permission-gap);
          padding: 10px 14px 8px;
          border-radius: 14px;
          background: #f0e8fa;
          text-align: left;
        }

        .meet-prompt-notice p { font-style: italic; }

        .meet-prompt-text-button {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          min-height: 29px;
          padding: 2px 5px;
          border-radius: 6px;
          background: transparent;
          color: var(--meet-prompt-accent);
          font-size: var(--meet-prompt-description-size);
          font-weight: 700;
        }

        .meet-prompt-text-button:hover:not(:disabled) { background: #e9dcfb; }
        .meet-prompt-notice .meet-prompt-text-button { justify-self: end; margin-top: 3px; }

        .meet-prompt-actions {
          display: grid;
          grid-template-columns: 1fr 1.3fr;
          gap: 10px;
          margin-top: var(--meet-prompt-gap);
        }

        .meet-prompt-card[data-step="permission"] .meet-prompt-actions {
          grid-template-columns: 1fr 1.76fr;
          margin-top: calc(var(--meet-prompt-permission-gap) + 5px);
        }

        .meet-prompt-primary,
        .meet-prompt-secondary,
        .meet-prompt-dashboard {
          display: flex;
          min-width: 0;
          min-height: var(--meet-prompt-button-height);
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 7px 10px;
          border: 1px solid transparent;
          border-radius: 13px;
          font-size: var(--meet-prompt-subheading-size);
          font-weight: 740;
          line-height: 1.2;
        }

        .meet-prompt-primary { background: linear-gradient(155deg, #7724db, #5615bf); color: #fff; }
        .meet-prompt-primary:hover:not(:disabled) { background: #5314b7; }
        .meet-prompt-primary:disabled { background: #9b72d8; color: #fff; opacity: 1; }

        .meet-prompt-secondary { border-color: #c9c7de; background: transparent; color: #474866; }
        .meet-prompt-secondary:hover:not(:disabled) { background: #efebf8; }

        .meet-prompt-dashboard {
          width: 100%;
          margin-top: var(--meet-prompt-gap);
          border-color: #c39cf2;
          background: transparent;
          color: var(--meet-prompt-accent);
        }

        .meet-prompt-dashboard:hover { background: #f0e8fa; }
        .meet-prompt-card button svg { flex: none; }

        .meet-prompt-error {
          margin-top: 10px;
          color: #9a294a;
          font-size: 13px;
          text-align: left;
        }

        @media (prefers-reduced-motion: reduce) {
          .meet-prompt-backdrop, .meet-prompt-card, .meet-prompt-panel { animation: none; transition: none; }
        }
      </style>
      <div id="pill-slot"></div>
      <div id="prompt-slot"></div>
      <div id="modal-slot"></div>
    `;
})();
