local out = io.open("C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/ports.txt","w")
local done=false
emu.register_frame_done(function()
  if done then return end
  done=true
  for tag,port in pairs(manager.machine.ioport.ports) do
    out:write("PORT ",tag,"\n")
    local ok,fields = pcall(function() return port.fields end)
    if ok and fields then
      for name,f in pairs(fields) do
        out:write("   FIELD ",name," bit=",tostring(f.bit)," mask=",tostring(f.mask),"\n")
      end
    end
  end
  out:close()
end)
