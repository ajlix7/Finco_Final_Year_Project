import React, { useState } from "react";
import { Link } from "react-router-dom";
import {
  Copy,
  ArrowRight,
  RotateCcw,
  MousePointer2,
  TextCursorInput,
  Table2,
  TriangleAlert,
  List,
  MessageSquare,
  Palette,
} from "lucide-react";
import Brand from "../components/Brand";
import "../styles/guide.css";

const demos = import.meta.glob("../examples/*.jsx", {
  eager: true,
  import: "default",
});
const files = import.meta.glob("../examples/*.jsx", {
  eager: true,
  query: "?raw",
  import: "default",
});
const topics = [
  [
    "Buttons",
    MousePointer2,
    "Buttons",
    "Choose one main action. Use a light button for a secondary choice and red for a decision like rejecting a claim.",
    "Click a button, then use Tab and Enter. The disabled button skips keyboard focus.",
    "Button.jsx",
    "The tone prop changes appearance. onClick tells React what to do when someone presses the button.",
    "/approvals",
  ],
  [
    "Forms",
    TextCursorInput,
    "Forms & receipts",
    "Collect details with labelled fields. A label tells people what to enter. The name identifies the answer in the form.",
    "Try a zero amount, then a positive one. A selected file stays on this device. Use a sample receipt.",
    "Controls.jsx · Field.jsx",
    "Input, Select and Textarea wrap a shared Field. The browser checks required and min before React runs the submit handler. FileUpload only displays the filename.",
    "/claims",
  ],
  [
    "Tables",
    Table2,
    "Tables",
    "Compare records that share the same columns.",
    "Narrow the window to see each row become a labelled list.",
    "Table.jsx",
    "Pair each header with one value in the same position in every row. Keep amounts formatted consistently.",
    "/",
  ],
  [
    "Details",
    List,
    "Record details",
    "Show one record as a set of labels and values.",
    "Compare this with Tables. Here each row describes the same claim.",
    "Details.jsx",
    "Pass an object as rows. Each key becomes a label and each value appears beside it.",
    "/approvals",
  ],
  [
    "Flags",
    TriangleAlert,
    "Flag reasons",
    "Explain why an item needs review without deciding the outcome for the reviewer.",
    "Read each reason independently. Put the most useful reason first.",
    "FlagReasons.jsx",
    "Pass a list of distinct reasons as plain text. The card presents reasons supplied by the page. It does not detect anomalies.",
    "/approvals",
  ],
  [
    "Feedback",
    MessageSquare,
    "Feedback",
    "Tell people what is happening while a screen waits for data.",
    "Switch between empty, loading and error to hear how each message reads.",
    "Feedback.jsx",
    "Use empty when there are no results and error when the request failed. Text between the tags replaces the default message.",
    "/",
  ],
];
const colours = [
  ["Navigation", "#10263B"],
  ["Body text", "#182943"],
  ["Primary action", "#096C5B"],
  ["Links", "#086855"],
  ["Warning text", "#834507"],
  ["Danger text", "#AB3524"],
  ["Page", "#F6F8FB"],
  ["Cards", "#FFFFFF"],
];
function Foundations() {
  return (
    <>
      <h2>Visual styles</h2>
      <p>
        These are the current Finco design choices. Use the shared components to
        inherit them.
      </p>
      <section>
        <h3>Colour palette</h3>
        <div className="swatches">
          {colours.map(([label, hex]) => (
            <div key={label}>
              <div style={{ background: hex }} />
              {label}
              <code>{hex}</code>
            </div>
          ))}
        </div>
      </section>
      <section>
        <h3>Inter · Type scale</h3>
        {[
          [30, "Page title"],
          [17, "Section title"],
          [14, "Body text"],
          [13, "Button text"],
        ].map(([size, label]) => (
          <div className="typeLine" key={size}>
            <span
              style={{ fontSize: size, fontWeight: size === 14 ? 400 : 650 }}
            >
              {label}
            </span>
            <code>{size}px</code>
          </div>
        ))}
        <p>
          Page titles reduce to 25px on small screens. Labels and controls may
          also adapt to the available space.
        </p>
      </section>
      <section>
        <h3>Spacing and corners</h3>
        <p>
          Use 8px between related controls and 16px between groups. Inputs use
          8px corners and cards use 14px corners.
        </p>
        <code>src/styles/global.css · src/styles/kit.css</code>
      </section>
    </>
  );
}
function Lesson({ topic }) {
  const [id, , title, intro, task, path, tip, route] = topic;
  const filename = "../examples/" + id + ".jsx",
    Demo = demos[filename];
  const [revision, reset] = useState(0),
    [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(files[filename]);
      setStatus("Copied");
    } catch {
      setStatus("Select the code below and copy it manually.");
    }
  }
  return (
    <>
      <h2>{title}</h2>
      <p>{intro}</p>
      <section className="demo">
        <div className="guideRow">
          <h3>Live example</h3>
          <button onClick={() => reset(revision + 1)}>
            <RotateCcw />
            Reset
          </button>
        </div>
        <p>{task}</p>
        <div className="stage">
          <Demo key={revision} />
        </div>
        <Link to={route}>
          See it on the{" "}
          {route === "/"
            ? "dashboard"
            : route === "/claims"
              ? "claim form"
              : "approval screen"}{" "}
          <ArrowRight />
        </Link>
      </section>
      <section>
        <h3>How it works</h3>
        <p>{tip}</p>
        <code>src/components/{path}</code>
      </section>
      <section>
        <div className="guideRow">
          <h3>Use this example</h3>
          <button onClick={copy}>
            <Copy />
            Copy code
          </button>
        </div>
        <p>
          Paste into a new file under <code>src/pages/</code>. The imports work
          from that folder. Register the page in{" "}
          <code>src/routes/AppRoutes.jsx</code> to give it a URL.
        </p>
        <span role="status">{status}</span>
        <pre tabIndex={0} aria-label={title + " example source"}>
          <code>{files[filename]}</code>
        </pre>
        <code>src/examples/{id}.jsx</code>
      </section>
    </>
  );
}
export default function UiKit() {
  const [current, set] = useState("Buttons");
  return (
    <div className="guide">
      <div className="guideTop">
        <Brand />
        <Link to="/">
          Dashboard <ArrowRight />
        </Link>
      </div>
      <main>
        <h1>Finco UI kit</h1>
        <p>
          Try the building blocks behind each screen. All examples use sample
          data and reset when you leave.
        </p>
        <details>
          <summary>New to React? Start here</summary>
          <ol>
            <li>
              A component is a reusable piece of a screen, like a Unity prefab.
              JSX describes what it displays.
            </li>
            <li>
              Props are settings you pass in, like the label on a button. State
              remembers changes while the component is on screen.
            </li>
            <li>
              Pick an example, try it and read the code below. Change a label in
              its example file to practise without editing a shared component.
            </li>
            <li>
              Run <code>npm run dev</code> from the frontend folder to see edits
              as you save. Only edit the shared component when you want every
              screen using it to change.
            </li>
          </ol>
        </details>
        <div className="guideGrid">
          <div className="choices" role="group" aria-label="Choose a topic">
            {[...topics, ["Styles", Palette, "Visual styles"]].map(
              ([id, Icon, label]) => (
                <button
                  key={id}
                  aria-pressed={current === id}
                  onClick={() => set(id)}
                >
                  <Icon />
                  {label}
                </button>
              ),
            )}
          </div>
          <div className="lesson">
            {current === "Styles" ? (
              <Foundations />
            ) : (
              <Lesson
                key={current}
                topic={topics.find((t) => t[0] === current)}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
