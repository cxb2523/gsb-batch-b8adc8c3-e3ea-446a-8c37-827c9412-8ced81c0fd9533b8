import esprima from 'esprima'
import { filter } from 'lodash'

export let prepareCode = (code) => {
  let result
  try {
    result = esprima.parseModule(code)
  } catch (e) {
    // Let evalCode turn this into a proper editor error instead of throwing
    // outside the caller's try/catch.
    console.warn('PrepareCode parse error :', e && e.message)
    return null
  }

  // get all the vars declarations
  let variables = filter(result.body, e => e.type === "VariableDeclaration")

  // build the object returned according to what is given
  let toneVar = filter(variables, v => ['t', 'tone', 'c'].includes(v.declarations[0].id.name))[0] || false
  if (toneVar) toneVar = toneVar.declarations[0].id.name

  let optionsVar = filter(variables, v => ['o', 'options'].includes(v.declarations[0].id.name))[0] || false
  if (optionsVar) optionsVar = optionsVar.declarations[0].id.name

  let allElements = variables.map(v => v.declarations[0].id.name)

  let returnStatement = `return {c: ${toneVar || 'null'}, o: ${optionsVar || 'null'}, e: [${allElements.join(',')}]}`

  return code + '\n\r' + returnStatement
}
