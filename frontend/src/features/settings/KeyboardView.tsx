import { keyLabel, keysFor, shownText, type KeyboardState } from './keyboard';
import './keyboard.css';

/**
 * BMO's on-screen keyboard as drawn (keyboard.ts has the logic): the text field and the
 * keys, the selected one highlighted. With `onTap`, a tap on a key (the touchscreen)
 * presses it.
 */
export function KeyboardView({
  state,
  secret,
  label,
  onTap,
}: {
  state: KeyboardState;
  secret: boolean;
  /** What the field holds, for screen readers ("Senha", "Busca"). */
  label: string;
  onTap?: (row: number, col: number) => void;
}) {
  const rows = keysFor(state.layer, secret);
  // The selected key, clamped like `currentKey` does.
  const selRow = Math.min(state.row, rows.length - 1);
  const selCol = Math.min(state.col, (rows[selRow]?.length ?? 1) - 1);
  return (
    <>
      <div className="kb-field" aria-label={label}>
        {shownText(state, secret)}
        <span className="kb-caret" />
      </div>
      <div className="kb" role="group" aria-label="Teclado">
        {rows.map((row, r) => (
          <div key={r} className="kb-row">
            {row.map((key, c) => (
              <span
                key={c}
                className={`kb-key kb-${key.kind}${r === selRow && c === selCol ? ' selected' : ''}`}
                role={onTap ? 'button' : undefined}
                onClick={onTap ? () => onTap(r, c) : undefined}
              >
                {keyLabel(key, state.reveal)}
              </span>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
