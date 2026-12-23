export type IntFieldProps = { field: number; value: number };

export type BytesFieldProps = { field: number; body: number[] };

export type TextFieldProps = { field: number; value: string };

export type TranslatedProps = { field: number; texts: Record<string, string> };
