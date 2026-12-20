import React from "react";
export function Button({ tone = "", ...props }) {
  return <button type="button" className={"btn " + tone} {...props} />;
}
