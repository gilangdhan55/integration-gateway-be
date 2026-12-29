import chalk from 'chalk'; 

const print = {
  success:(msg) => chalk.green(`${msg}`),
  error:(msg) => chalk.red(`${msg}`),
  warn:(msg) => chalk.yellow(`${msg}`),
  info:(msg) => chalk.blue(`${msg}`),
};
 
export default print;