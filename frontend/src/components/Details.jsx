import React from "react";
export function Details({ title, rows }) {
  return (
    <section>
      <h2>{title}</h2>
      {Object.entries(rows).map(([k, v]) => (
        <div className="item row" key={k}>
          {k}
          <b>{v}</b>
        </div>
      ))}
    </section>
  );
}
