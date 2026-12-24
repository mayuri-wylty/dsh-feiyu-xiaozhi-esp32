import * as React from 'react'

export const h = React.createElement
export const Fragment = React.Fragment
export const useState = React.useState
export const useEffect = React.useEffect
export const useCallback = React.useCallback
export const useRef = React.useRef
export const useMemo = typeof React.useMemo === 'function'
  ? React.useMemo
  : (fn) => fn()
export const useReducer = typeof React.useReducer === 'function'
  ? React.useReducer
  : (reducer, init) => {
    const [s, setS] = useState(init)
    return [s, (action) => setS((prev) => reducer(prev, action))]
  }
