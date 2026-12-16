// Extends `expect` with DOM matchers such as toBeInTheDocument and
// toHaveAttribute, so the navigation/route boundary tests can assert on what
// was actually rendered instead of on component internals.
import '@testing-library/jest-dom';
