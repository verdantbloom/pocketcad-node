/**
 * A message with the names it quotes kept out of the picture of a feedback report, which is public. A name may
 * have quotes in it, so everything from the first quote to the last is left out, as in app/quotes.ts.
 */
export function Quoted(props: { text: string }) {
  const m = /^([^"]*)(".*(?:"|\.\.\.|…))(.*)$/s.exec(props.text);
  if (!m) return <>{props.text}</>;
  return (
    <>
      {m[1]}
      <span data-html2canvas-ignore>{m[2]}</span>
      {m[3]}
    </>
  );
}
