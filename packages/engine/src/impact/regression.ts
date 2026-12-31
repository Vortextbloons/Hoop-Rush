export interface RidgeRow {
  readonly columns?: ReadonlyMap<number, number>;
  /**
   * Compact sparse design: each entry encodes a column index and a ±1 value.
   * Nonnegative entries are +1; negative entries encode -1 as `-(column + 1)`.
   */
  readonly signedColumns?: readonly number[];
  readonly value: number;
  readonly weight: number;
}

export interface RidgeFit {
  readonly coefficients: Float64Array;
}

function solve(matrix: Float64Array, rightHand: Float64Array, size: number): Float64Array {
  const values = Float64Array.from(rightHand);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    let largest = Math.abs(matrix[column * size + column] ?? 0);
    for (let row = column + 1; row < size; row += 1) {
      const candidate = Math.abs(matrix[row * size + column] ?? 0);
      if (candidate > largest) {
        largest = candidate;
        pivot = row;
      }
    }
    if (largest < 1e-12) continue;
    if (pivot !== column) {
      for (let index = 0; index < size; index += 1) {
        const left = matrix[column * size + index] ?? 0;
        matrix[column * size + index] = matrix[pivot * size + index] ?? 0;
        matrix[pivot * size + index] = left;
      }
      const swap = values[column] ?? 0;
      values[column] = values[pivot] ?? 0;
      values[pivot] = swap;
    }
    const diagonal = matrix[column * size + column] ?? 0;
    for (let row = column + 1; row < size; row += 1) {
      const factor = (matrix[row * size + column] ?? 0) / diagonal;
      if (factor === 0) continue;
      for (let index = column; index < size; index += 1) {
        const position = row * size + index;
        matrix[position] = (matrix[position] ?? 0) - factor * (matrix[column * size + index] ?? 0);
      }
      values[row] = (values[row] ?? 0) - factor * (values[column] ?? 0);
    }
  }
  const solution = new Float64Array(size);
  for (let row = size - 1; row >= 0; row -= 1) {
    let total = values[row] ?? 0;
    for (let column = row + 1; column < size; column += 1) {
      total -= (matrix[row * size + column] ?? 0) * (solution[column] ?? 0);
    }
    const diagonal = matrix[row * size + row] ?? 0;
    solution[row] = Math.abs(diagonal) < 1e-12 ? 0 : total / diagonal;
  }
  return solution;
}

export function fitRidge(rows: readonly RidgeRow[], penalties: readonly number[]): RidgeFit {
  const columnCount = penalties.length;
  const matrix = new Float64Array(columnCount * columnCount);
  const rightHand = new Float64Array(columnCount);
  let usableRows = 0;
  const entryColumns: number[] = [];
  const entryValues: number[] = [];

  for (const row of rows) {
    if (!(row.weight > 0)) continue;
    usableRows += 1;
    let entryCount = 0;
    const signed = row.signedColumns;
    if (signed !== undefined) {
      for (let index = 0; index < signed.length; index += 1) {
        const entry = signed[index]!;
        const column = entry >= 0 ? entry : -entry - 1;
        if (column >= columnCount) continue;
        entryColumns[entryCount] = column;
        entryValues[entryCount] = entry >= 0 ? 1 : -1;
        entryCount += 1;
      }
    } else if (row.columns !== undefined) {
      for (const [column, value] of row.columns) {
        if (column < 0 || column >= columnCount || value === 0) continue;
        entryColumns[entryCount] = column;
        entryValues[entryCount] = value;
        entryCount += 1;
      }
    }
    for (let index = 0; index < entryCount; index += 1) {
      const column = entryColumns[index]!;
      const value = entryValues[index]!;
      rightHand[column] = (rightHand[column] ?? 0) + row.weight * value * row.value;
      for (let otherIndex = 0; otherIndex < entryCount; otherIndex += 1) {
        const other = entryColumns[otherIndex]!;
        if (other < column) continue;
        const otherValue = entryValues[otherIndex]!;
        const contribution = row.weight * value * otherValue;
        const upper = column * columnCount + other;
        const lower = other * columnCount + column;
        matrix[upper] = (matrix[upper] ?? 0) + contribution;
        if (lower !== upper) matrix[lower] = (matrix[lower] ?? 0) + contribution;
      }
    }
  }

  if (usableRows === 0 || columnCount === 0) {
    return { coefficients: new Float64Array(columnCount) };
  }

  for (let column = 0; column < columnCount; column += 1) {
    matrix[column * columnCount + column] = (matrix[column * columnCount + column] ?? 0) + (penalties[column] ?? 0);
  }

  return { coefficients: solve(matrix, rightHand, columnCount) };
}
