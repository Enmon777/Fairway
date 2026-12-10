const normalize = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
function distance(a: string, b: string) {
  let prior = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 0; i < a.length; i++) {
    const row = [i + 1];
    for (let j = 0; j < b.length; j++)
      row.push(
        Math.min(
          row[j] + 1,
          prior[j + 1] + 1,
          prior[j] + Number(a[i] !== b[j]),
        ),
      );
    prior = row;
  }
  return prior[b.length];
}
export function matchPlayer(
  name: string,
  players: { id: string; full_name: string }[],
) {
  const query = normalize(name);
  if (query.length < 3) return null;
  const ranked = players
    .map((player) => {
      const parts = normalize(player.full_name).split(" ");
      const swapped = [...parts].reverse().join(" ");
      const initial = parts.length > 1 ? parts.at(-1) + " " + parts[0][0] : "";
      const firstNameInitial =
        parts.length > 1 ? parts[0] + " " + parts.at(-1)![0] : "";
      return {
        id: player.id,
        score: Math.min(
          ...[parts.join(" "), swapped, initial, firstNameInitial]
            .filter(Boolean)
            .map(
              (candidate) =>
                distance(query, candidate) /
                Math.max(query.length, candidate.length),
            ),
        ),
      };
    })
    .sort((a, b) => a.score - b.score);
  return ranked[0] &&
    ranked[0].score <= 0.28 &&
    (!ranked[1] || ranked[1].score - ranked[0].score > 0.09)
    ? ranked[0].id
    : null;
}

export function matchHandwrittenName(
  names: string[],
  players: { id: string; full_name: string }[],
) {
  const queries = names.map(normalize).filter((name) => name.length >= 4);
  const ranked = players
    .map((player) => {
      const [first, ...rest] = normalize(player.full_name).split(" ");
      if (!first) return { id: player.id, score: Infinity };
      const last = rest.at(-1);
      const namesOnCard = [player.full_name, last ? first + " " + last[0] : ""]
        .filter(Boolean)
        .map(normalize);
      const score = Math.min(
        ...queries.map((query) => {
          const [word, initial] = query.split(" ");
          const comparison =
            /^[til]/.test(word) && first.startsWith("j")
              ? "j" + word.slice(1)
              : word;
          const firstEdits = distance(comparison, first);
          const initialMatches = Boolean(last && initial?.[0] === last[0]);
          const shorthandScore =
            word.length >= 4 &&
            first.length >= 4 &&
            (firstEdits <= 1 ||
              (initialMatches && first.length >= 5 && firstEdits === 2))
              ? firstEdits * 0.17 + (initialMatches ? 0.04 : 0.16)
              : Infinity;
          return Math.min(
            shorthandScore,
            ...namesOnCard.map((name) => {
              const edits = distance(query, name);
              return edits / Math.max(query.length, name.length);
            }),
          );
        }),
      );
      return { id: player.id, score };
    })
    .sort((a, b) => a.score - b.score);
  const [best, next] = ranked;
  return best && best.score <= 0.39 && (!next || next.score - best.score > 0.09)
    ? best.id
    : null;
}
