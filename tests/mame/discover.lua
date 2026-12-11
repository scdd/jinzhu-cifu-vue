local out = io.open("C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/discover.txt","w")
local done=false
emu.register_frame_done(function()
  if done then return end
  done=true
  local m=manager.machine
  for tag,dev in pairs(m.devices) do
    out:write("DEV ",tag,"\n")
    for name,sp in pairs(dev.spaces) do
      out:write("  SPACE ",name," size=", tostring(sp.addr_width), "\n")
    end
    local ok,shares = pcall(function() return dev.memory end)
    if ok and shares then
      for i,sh in ipairs(shares) do
        out:write("  SHARE ",sh.tag," size=",tostring(sh.size),"\n")
      end
    end
  end
  out:close()
end)
