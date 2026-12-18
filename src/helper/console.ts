import chalk from 'chalk'; 

const print = {
  success:(msg: string) => chalk.green(`${msg}`),
  error:(msg: string) => chalk.red(`${msg}`),
  warn:(msg: string) => chalk.yellow(`${msg}`),
  info:(msg: string) => chalk.blue(`${msg}`),
};
 
export default print;