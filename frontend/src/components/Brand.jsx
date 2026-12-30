import React from "react";
import { Link } from "react-router-dom";
import { Layers } from "lucide-react";
export default function Brand() {
  return (
    <Link className="brand" to="/">
      <Layers size={30} />
      Finco
    </Link>
  );
}
