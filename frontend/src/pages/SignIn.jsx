import React from "react";
import { Link } from "react-router-dom";
import Brand from "../components/Brand";
export default function SignIn() {
  return (
    <section className="auth">
      <Brand />
      <h1>Sign in</h1>
      <p>Preview only. Sign-in is coming soon.</p>
      <label>
        Email address
        <input disabled type="email" placeholder="you@company.com" />
      </label>
      <label>
        Password
        <input disabled type="password" />
      </label>
      <button disabled>Sign in</button>
      <Link to="/">Explore sample dashboard →</Link>
    </section>
  );
}
