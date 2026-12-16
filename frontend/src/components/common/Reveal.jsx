import React from 'react';

export default function Reveal({ children, delay = 0, className = '', id }) {
  return (
    <div
      id={id}
      className={`animate-fade-in ${className}`}
      style={{ animationDelay: `${delay}s` }}
    >
      {children}
    </div>
  );
}
