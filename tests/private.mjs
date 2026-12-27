// Tests get a home folder of their own, so they never touch the projects,
// settings or running workers of the person who runs them.
import fs from 'node:fs'
import os from 'node:os'
if(!process.env.FACTORY_TEST_HOME){
  process.env.PLAYWRIGHT_BROWSERS_PATH??=os.homedir()+'/Library/Caches/ms-playwright'
  const home=fs.realpathSync(fs.mkdtempSync(os.tmpdir()+'/factory-home-'))
  fs.writeFileSync(home+'/.gitconfig','[user]\n\tname = Test\n\temail = test@localhost\n[init]\n\tdefaultBranch = main\n')
  process.env.FACTORY_TEST_HOME=process.env.HOME=home
  process.on('exit',()=>fs.rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100}))
}
