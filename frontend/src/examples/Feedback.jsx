import React, { useState } from "react";
import { Select } from "../components/UI";
import Feedback from "../components/Feedback";
export default function Messages() {
  const [state, setState] = useState("empty");
  return (
    <div>
      <Select
        label="Display state"
        options={["empty", "loading", "error"]}
        value={state}
        onChange={(event) => setState(event.target.value)}
      />
      <Feedback state={state} />
    </div>
  );
}
