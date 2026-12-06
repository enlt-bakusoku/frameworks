export type TaskRunField = {
  key: string
  label: string
  type: 'text' | 'select' | 'user'
  required: boolean
  placeholder: string
  options: { value: string, label: string }[]
}

export type TaskRunTarget = {
  id: string
  name: string
  description: string
  fields: TaskRunField[]
}
