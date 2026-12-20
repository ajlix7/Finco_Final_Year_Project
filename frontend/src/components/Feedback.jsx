import React from "react";
export default function Feedback({ state, children }) {
  return (
    <section role={state === "error" ? "alert" : "status"}>
      {children ||
        {
          loading: "Loading...",
          empty: "No records available.",
          error: "Unable to load records.",
        }[state]}
    </section>
  );
}
