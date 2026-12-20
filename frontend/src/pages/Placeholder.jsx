import React from "react";
import { Link } from "react-router-dom";
export default function Placeholder({ name }) {
  return (
    <>
      <h1>{name}</h1>
      <p>This screen is coming soon.</p>
      <Link to="/">Return to dashboard</Link>
    </>
  );
}
