import { css } from 'lit'

export const scrollbarStyles = css`
  @supports not selector(*::-webkit-scrollbar) {
    :host, * {
      scrollbar-color: var(--mn-color-border-strong, #b8c0b9) transparent;
      scrollbar-width: thin;
    }
  }
  :host::-webkit-scrollbar, *::-webkit-scrollbar {
    width: 8px;
    height: 8px;
  }
  :host::-webkit-scrollbar-track, *::-webkit-scrollbar-track {
    background: transparent;
  }
  :host::-webkit-scrollbar-thumb, *::-webkit-scrollbar-thumb {
    border-radius: var(--mn-radius-full, 999px);
    background: var(--mn-color-border-strong, #b8c0b9);
  }
`
