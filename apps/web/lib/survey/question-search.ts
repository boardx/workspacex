const normalize = (text: string) => text.normalize("NFKC").trim().toLocaleLowerCase();

/** Numbers need a Q prefix so ordinary numeric answers and titles remain searchable. */
export function questionSearch(query: string) {
  const term = normalize(query);
  const keywords = term.split(/\s+/).map(word => {
    const number = /^q(\d+)$/.exec(word);
    return number ? Number(number[1]) : word;
  });
  return {
    term,
    matches(number: number, text: string) {
      if (!term) return true;
      const content = normalize(text);
      return keywords.every(word => typeof word === "number" ? number === word : content.includes(word));
    },
  };
}
