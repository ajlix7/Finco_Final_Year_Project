import React from "react";
import { TriangleAlert } from "lucide-react";
export function FlagReasons({ reasons }) {
  return (
    <section className="warning">
      <h2>
        <TriangleAlert /> Flagged for review
      </h2>
      <p>Check these reasons before approving.</p>
      <ol>
        {reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ol>
      <small>
        Rules and the anomaly model flag claims for review. You make the
        decision.
      </small>
    </section>
  );
}
