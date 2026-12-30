import React from "react";
import { FlagReasons } from "../components/UI";
export default function Flags() {
  return (
    <FlagReasons
      reasons={[
        "The amount is four times the usual transport claim.",
        "This is the first claim from this vendor.",
      ]}
    />
  );
}
