const BASE_DELAY_SECONDS = 5;
const MAX_DELAY_SECONDS = 300;

export const backoffSeconds = (attempts: number, random: number) => {
  const ceiling = Math.min(MAX_DELAY_SECONDS, BASE_DELAY_SECONDS * 2 ** (attempts - 1));
  return Math.ceil(ceiling / 2 + (random * ceiling) / 2);
};
