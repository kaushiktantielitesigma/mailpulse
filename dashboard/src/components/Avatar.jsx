import { colorFor, initialOf } from '../utils.js'

export default function Avatar({ name, size = 32 }) {
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, background: colorFor(name), fontSize: size * 0.42 }}
    >
      {initialOf(name)}
    </span>
  )
}
