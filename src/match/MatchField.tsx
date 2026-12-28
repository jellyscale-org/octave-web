import { useId, type Ref } from "react";
import { Icon } from "../components/Icons.tsx";
import { queryLimit } from "../data/search.ts";
import { words } from "../words.ts";

interface MatchFieldProps {
  text: string;
  fieldRef: Ref<HTMLInputElement>;
  // A change is under way: what is typed waits for it.
  waits: boolean;
  onType: (text: string) => void;
  // Asks for what is typed at once.
  onSearch: () => void;
  onClose: () => void;
}

// The search for a title, in the shape of the one in the top bar.
export function MatchField({ text, fieldRef, waits, onType, onSearch, onClose }: MatchFieldProps) {
  const id = useId();
  return (
    <form
      className="header__search match__field"
      role="search"
      aria-label={words["match.field"]()}
      onSubmit={(event) => {
        event.preventDefault();
        if (!waits) onSearch();
      }}
    >
      <Icon name="search" />
      <label className="visually-hidden" htmlFor={id}>{words["match.field"]()}</label>
      <input
        id={id}
        ref={fieldRef}
        type="search"
        autoComplete="off"
        enterKeyHint="search"
        maxLength={queryLimit}
        placeholder={words["match.field"]()}
        readOnly={waits}
        value={text}
        onChange={(event) => onType(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing || text === "") return;
          // The first Escape clears, as in the top bar, and the next closes; while a change is under way none clears.
          event.preventDefault();
          if (waits) onClose();
          else onType("");
        }}
      />
      {text && (
        <button
          className="icon-button"
          type="button"
          aria-label={words["search.clear"]()}
          title={words["search.clear"]()}
          onClick={(event) => {
            if (waits) return;
            event.currentTarget.form?.querySelector("input")?.focus();
            onType("");
          }}
        >
          <Icon name="close" />
        </button>
      )}
    </form>
  );
}
