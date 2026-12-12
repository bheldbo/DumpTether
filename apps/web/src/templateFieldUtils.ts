import type {
  FieldValueMap,
  TaskTemplateDetailResponse,
} from './types';

export function withDefaultFieldValues(
  fields: TaskTemplateDetailResponse['fields'],
  values: FieldValueMap,
): FieldValueMap {
  return Object.fromEntries(
    fields.map((field) => [
      field.id,
      values[field.id] ?? (field.type === 'Checkbox' ? false : null),
    ]),
  );
}
